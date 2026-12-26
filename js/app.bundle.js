/**
 * Clasura App Bundle (Production)
 * Generated at: 2026-12-26T18:23:40.511Z
 * Version: 20261226-182340
 * Modules: 22
 */

/* =================== [MODULE: errors.js] =================== */
"use strict";
/* ============ GLOBAL ERROR BOUNDARY & TELEMETRİ ============ */

(function() {
  var STORAGE_KEY = 'clasura_error_logs_v1';
  var MAX_LOGS = 20;

  function safeStorageGet() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function safeStorageSet(logs) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(logs.slice(-MAX_LOGS)));
    } catch (e) {}
  }

  function formatError(msg, src, line, col, err, type) {
    var stack = '';
    if (err && err.stack) {
      stack = String(err.stack).slice(0, 1000);
    }
    var shortSrc = src ? String(src).split('/').pop() : 'inline';
    return {
      id: Date.now() + '-' + Math.random().toString(36).substr(2, 5),
      ts: new Date().toISOString(),
      type: type || 'error',
      msg: String(msg || 'Bilinmeyen Hata'),
      src: shortSrc,
      line: line || 0,
      col: col || 0,
      stack: stack,
      tab: (window.APP && window.APP.activeTab) || 'unknown'
    };
  }

  function recordError(item) {
    var logs = safeStorageGet();
    logs.push(item);
    safeStorageSet(logs);

    // Supabase telemetri gönderim denemesi (arka planda sessiz)
    try {
      if (window.SB_URL && window.SB_KEY && window.USE_SUPABASE) {
        fetch(window.SB_URL + '/rest/v1/error_logs', {
          method: 'POST',
          headers: {
            'apikey': window.SB_KEY,
            'Authorization': 'Bearer ' + window.SB_KEY,
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal'
          },
          body: JSON.stringify({
            message: item.msg,
            source: item.src,
            line: item.line,
            col: item.col,
            stack: item.stack,
            tab: item.tab,
            created_at: item.ts
          })
        }).catch(function() { /* sessiz yut */ });
      }
    } catch (e) {}
  }

  window.APP_ERRORS = {
    getLogs: safeStorageGet,
    clearLogs: function() {
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    },
    report: function(err, context) {
      var item = formatError(
        err ? (err.message || String(err)) : 'Manuel Rapor',
        context || 'manual',
        0, 0, err, 'manual'
      );
      recordError(item);
      return item;
    }
  };

  // 1. Global JS Hatalarını Yakala
  window.onerror = function(msg, src, line, col, err) {
    var item = formatError(msg, src, line, col, err, 'uncaught');
    recordError(item);
    // Hatanın varsayılan tarayıcı konsoluna da basılmasını engelleme (false dön)
    return false;
  };

  // 2. Asenkron Yakalanmamış Promise Hatalarını Yakala
  window.addEventListener('unhandledrejection', function(event) {
    var reason = event.reason;
    var msg = 'Unhandled Rejection';
    var err = null;
    if (reason instanceof Error) {
      msg = reason.message;
      err = reason;
    } else if (typeof reason === 'string') {
      msg = reason;
    } else if (reason) {
      try { msg = JSON.stringify(reason); } catch (e) { msg = String(reason); }
    }
    var item = formatError(msg, 'promise', 0, 0, err, 'unhandledrejection');
    recordError(item);
  });
})();

/* =================== [MODULE: store.js] =================== */
"use strict";
/* ============ MERKEZI STORAGE SARMALAYICI ============ */
/* localStorage'a her yerden doğrudan erişmek yerine bu kullanılmalı.
   JSON parse/stringify hataları otomatik olarak yakalanır. */
var Store = (function() {
  function get(k, def) {
    try { var v = localStorage.getItem(k); return v !== null ? JSON.parse(v) : def; }
    catch(e) { return def !== undefined ? def : null; }
  }
  function set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch(e) {}
  }
  function del(k) {
    try { localStorage.removeItem(k); } catch(e) {}
  }
  return { get: get, set: set, del: del };
})();

/* =================== [MODULE: state.js] =================== */
"use strict";
/* ============ MERKEZI UYGULAMA STATE ============ */
/* Tüm window._* değişkenleri burada toplanır.
   window._basket yerine APP.basket, window._draft yerine APP.draft vb. kullanın. */
if (!window.APP) {
  window.APP = {
    basket:           null,  // başlatma için null — basket() lazy load yapar
    draft:            null,  // başlatma için null — draft() lazy load yapar
    live:             {},
    liveAt:           0,
    liveCache:        {},
    draftDockCollapsed: false,
    swipeQueue:       [],
    swipeIdx:         0,
    swipePassed:      {},
    swipeBusy:        false,
    swipeCardCleanup: null,
    swipeChapterTimer:null,
    aiOddsPeriodicTimer: null
  };
}

var TYPE_TR={banko:'Banko',plase:'Plase',surpriz:'Sürpriz',uzun:'Uzun vadeli',diger:'Diğer'};
var ST_TR={open:'Bekliyor',won:'Tuttu',lost:'Yattı',void:'İptal'};
var TYPE_WA={banko:'BANKO',plase:'PLASE',surpriz:'SÜRPRİZ',uzun:'UZUN VADELİ',diger:'KUPON'};

/* ============ DURUM ============ */
var S={settings:{start:0,members:[]},proposals:[],coupons:[],adjustments:[],votesRevealed:null};
var ME={name:(function(){try{return localStorage.getItem('kk-name')||'';}catch(e){return '';}})(),pin:''};
var fmtTL=function(n){return new Intl.NumberFormat('tr-TR',{maximumFractionDigits:0}).format(n)+' TL';};
var fmtOdd=function(n){return (Math.round(n*100)/100).toFixed(2);};
function numOdd(odd){
  if(typeof odd==='number'&&isFinite(odd))return odd;
  var n=parseFloat(String(odd==null?'':odd).replace(',','.'));
  return isFinite(n)?n:0;
}
function oddClass(odd){
  odd=numOdd(odd)||1;
  if(odd<1.60)return {k:'banko',t:'Banko'};
  if(odd<=2.25)return {k:'plase',t:'Plase'};
  return {k:'surpriz',t:'Sürpriz'};
}
function proposalBaseOdd(p){
  if(!p)return 1;
  var init=numOdd(p.initialOdd!=null?p.initialOdd:p.initial_odd);
  if(!init||isNaN(init)||init<=0){
    if(typeof getStoredInitialOdd==='function'){
      var stored=getStoredInitialOdd(p.id);
      if(stored&&stored>0)init=stored;
    }
  }
  return (init&&init>0)?init:(numOdd(p.odd)||1);
}
function proposalCategory(p){
  if(!p)return {k:'banko',t:'Banko'};
  if(p.cls==='uzun')return {k:'uzun',t:'Uzun vadeli'};
  return oddClass(proposalBaseOdd(p));
}
function dstr(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function todayStr(){return dstr(new Date());}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,6);}
function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
function toast(m){
  if(window.toastController){
    window.toastController.create({message:String(m),duration:2300,position:'bottom',color:'dark'}).then(function(t){t.present();});
    return;
  }
  var t=document.getElementById('toast');if(!t)return;t.textContent=m;t.classList.add('show');setTimeout(function(){t.classList.remove('show');},2300);
}
/* Üye renkleri — öneren ve oy isimleri her yerde aynı renkte görünür */
var MEMBER_COLORS=['#e63946','#1d7fbf','#0d9e6e','#c46a10','#8e44ad','#d81b60','#455a64','#6d4c41'];
function memberColor(name){
  var ms=(S.settings.members||[]).map(function(m){return (m||'').trim();}).filter(Boolean);
  var ix=ms.indexOf(name);
  if(ix<0){var h=0;for(var i=0;i<name.length;i++)h=(h*31+name.charCodeAt(i))%997;ix=h;}
  return MEMBER_COLORS[ix%MEMBER_COLORS.length];
}
function nameSpan(n){return '<b style="color:'+memberColor(n)+'">'+esc(n)+'</b>';}
/** Kupon bacağındaki tüm önerenler (by + also; propId varsa öneriden zenginleştir). */
function selectionProposers(s){
  var names=[], seen={};
  function add(n){
    n=(n||'').trim();
    if(!n||seen[n])return;
    seen[n]=1;names.push(n);
  }
  if(!s)return names;
  add(s.by);
  (s.also||[]).forEach(add);
  if(s.propId){
    var p=(S.proposals||[]).filter(function(x){return x.id===s.propId;})[0];
    if(p){add(p.by);(p.also||[]).forEach(add);}
  }
  return names;
}
function selectionProposersHtml(s){
  var names=selectionProposers(s);
  return names.length?names.map(nameSpan).join(', '):'';
}
function selectionProposersText(s){
  return selectionProposers(s).join(', ');
}
/** Aynı bahis (öneri / event+market+pick) — kupon tekrarına bakılmaz. */
function selectionBetKey(s){
  if(!s)return '';
  if(s.propId)return 'p:'+String(s.propId);
  if(s.eventId!=null&&s.mktI!=null&&s.no!=null)return 'e:'+s.eventId+':'+s.mktI+':'+s.no;
  return 'm:'+String(s.match||'')+'|'+String(s.market||'')+'|'+String(s.pick||'');
}
function copyText(txt){
  return navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(txt):new Promise(function(res,rej){
    var ta=document.createElement('textarea');ta.value=txt;document.body.appendChild(ta);ta.select();
    try{document.execCommand('copy');res();}catch(e){rej(e);}document.body.removeChild(ta);
  });
}

/* =================== [MODULE: gate.js] =================== */
"use strict";
/* ============ WEB ACCESS GATEKEEPER ============ */
var GATE_SECRET = "Macau2026.";
var GATE_STORAGE_KEY = "kk_gate_auth";

function normalizeGateInput(str) {
  if (!str) return '';
  return String(str)
    .trim()
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[“”"']/g, '');
}

function isValidGateSecret(val) {
  if (!val) return false;
  var v = normalizeGateInput(val);
  // Hem noktalı ("macau2026.") hem noktasız ("macau2026") her durumda geçerli kabul edilir
  return v === "macau2026." || v === "macau2026";
}

function isStandaloneApp() {
  try {
    if (window.navigator && window.navigator.standalone === true) return true;
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true;
    if (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches) return true;
    if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.kklogin) return true;
  } catch (e) {}
  return false;
}

function checkSecretLinkParam() {
  try {
    var sp = new URLSearchParams(window.location.search);
    var key = sp.get('key') || sp.get('k') || sp.get('pass') || sp.get('code');
    if (key && isValidGateSecret(key)) {
      persistGateAuth();
      sp.delete('key'); sp.delete('k'); sp.delete('pass'); sp.delete('code');
      var clean = sp.toString() ? '?' + sp.toString() : '';
      if (window.history && window.history.replaceState) {
        window.history.replaceState({}, document.title, window.location.pathname + clean + window.location.hash);
      }
      return true;
    }
  } catch (e) {}
  return false;
}

function hasStoredGateAuth() {
  try {
    var val = localStorage.getItem(GATE_STORAGE_KEY) || '';
    if (isValidGateSecret(val)) return true;
    var m = document.cookie.match(/(?:^|; )kk_gate_auth=([^;]*)/);
    if (m && isValidGateSecret(decodeURIComponent(m[1]))) {
      localStorage.setItem(GATE_STORAGE_KEY, GATE_SECRET);
      return true;
    }
  } catch (e) {}
  return false;
}

function persistGateAuth() {
  try { localStorage.setItem(GATE_STORAGE_KEY, GATE_SECRET); } catch (e) {}
  try {
    document.cookie = 'kk_gate_auth=' + encodeURIComponent(GATE_SECRET) + ';path=/;max-age=31536000;SameSite=Lax';
  } catch (e) {}
}

function isGatePassed() {
  // 1. App (PWA / Standalone / iOS Native) ise asla şifre sorma
  if (isStandaloneApp()) return true;

  // 2. Gizli link ile gelinmişse yetkilendir ve geç
  if (checkSecretLinkParam()) return true;

  // 3. Daha önce bu cihazda şifre girilmişse geç
  if (hasStoredGateAuth()) return true;

  return false;
}

// Erken gizli link kontrolü
try { checkSecretLinkParam(); } catch (e) {}

function showGateOverlay(onSuccess) {
  var overlay = document.getElementById('gateOverlay');
  if (!overlay) {
    if (typeof onSuccess === 'function') onSuccess();
    return;
  }

  overlay.style.display = 'flex';

  var form = document.getElementById('gateForm');
  var input = document.getElementById('gatePasswordInput');
  var rememberCheck = document.getElementById('gateRememberCheck');
  var errorMsg = document.getElementById('gateErrorMsg');
  var eyeBtn = document.getElementById('btnGateToggleEye');
  var eyeIcon = document.getElementById('gateEyeIcon');

  if (eyeBtn && input) {
    eyeBtn.onclick = function(e) {
      if (e && e.preventDefault) e.preventDefault();
      if (input.type === 'password') {
        input.type = 'text';
        if (eyeIcon) eyeIcon.setAttribute('name', 'eye-off-outline');
      } else {
        input.type = 'password';
        if (eyeIcon) eyeIcon.setAttribute('name', 'eye-outline');
      }
    };
  }

  if (input) {
    input.value = '';
    input.oninput = function() {
      if (errorMsg) errorMsg.style.display = 'none';
    };
    setTimeout(function() { input.focus(); }, 250);
  }
  if (errorMsg) errorMsg.style.display = 'none';

  var handled = false;
  function handleSubmit(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (handled) return;

    var rawVal = input ? input.value : '';
    if (isValidGateSecret(rawVal)) {
      handled = true;
      if (!rememberCheck || rememberCheck.checked) {
        persistGateAuth();
      }
      overlay.style.opacity = '0';
      overlay.style.transition = 'opacity 0.25s ease-out';
      setTimeout(function() {
        overlay.style.display = 'none';
        overlay.style.opacity = '1';
        if (typeof onSuccess === 'function') onSuccess();
      }, 250);
    } else {
      if (errorMsg) {
        errorMsg.textContent = 'Hatalı şifre. Lütfen tekrar deneyin.';
        errorMsg.style.display = 'block';
      }
      if (input) {
        input.focus();
        input.select();
      }
    }
  }

  if (form) form.onsubmit = handleSubmit;
  var btn = document.getElementById('btnGateSubmit');
  if (btn) btn.onclick = handleSubmit;
}

/* =================== [MODULE: supabase.js] =================== */
"use strict";
/* ============ SUNUCU KÖPRÜSÜ ============ */
/* ============ SUPABASE KÖPRÜSÜ (TEST — canlı Apps Script değil) ============ */
function sbHeaders(extra){
  var h={apikey:SB_KEY,Authorization:'Bearer '+SB_KEY,'Content-Type':'application/json'};
  if(extra)for(var k in extra)h[k]=extra[k];
  return h;
}
function sbFetch(path,opts){
  opts=opts||{};
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timeoutMs = opts.timeout || 7500;
  var timer = controller ? setTimeout(function(){ controller.abort(); }, timeoutMs) : null;
  var b = opts.body != null ? (typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)) : undefined;

  return fetch(SB_URL+'/rest/v1/'+path,{
    method:opts.method||'GET',
    headers:sbHeaders(opts.headers),
    body:b,
    signal:controller ? controller.signal : undefined
  }).then(function(r){
    if(timer) clearTimeout(timer);
    return r.text().then(function(t){
      if(!r.ok)throw new Error((t&&t.slice(0,200))||('HTTP '+r.status));
      if(!t)return null;
      try{return JSON.parse(t);}catch(e){return t;}
    });
  }).catch(function(err){
    if(timer) clearTimeout(timer);
    throw err;
  });
}
function sbRpc(name,args,opts){
  opts=opts||{};
  var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  var timeoutMs = opts.timeout || 7500;
  var timer = controller ? setTimeout(function(){ controller.abort(); }, timeoutMs) : null;

  return fetch(SB_URL+'/rest/v1/rpc/'+name,{
    method:'POST',
    headers:sbHeaders(),
    body:JSON.stringify(args||{}),
    signal:controller ? controller.signal : undefined
  }).then(function(r){
    if(timer) clearTimeout(timer);
    return r.text().then(function(t){
      if(!r.ok)throw new Error((t&&t.slice(0,200))||('RPC '+r.status));
      if(!t)return null;
      try{return JSON.parse(t);}catch(e){return t;}
    });
  }).catch(function(err){
    if(timer) clearTimeout(timer);
    throw err;
  });
}
var _initialOddsCache = null;
var _initialOddsPendingSave = false;
var _initialOddsSaveTimer = null;

function getInitialOddsCache() {
  if (_initialOddsCache) return _initialOddsCache;
  try {
    var raw = localStorage.getItem('clasura_initial_odds');
    _initialOddsCache = raw ? JSON.parse(raw) : {};
  } catch(e) {
    _initialOddsCache = {};
  }
  return _initialOddsCache;
}

function loadRemoteInitialOdds() {
  return sbFetch('team_stats?team_name=eq.__system_initial_odds__&select=raw_data').then(function(rows) {
    if (rows && rows.length && rows[0].raw_data && typeof rows[0].raw_data === 'object') {
      var cache = getInitialOddsCache();
      var remote = rows[0].raw_data;
      for (var k in remote) {
        if (remote[k] != null && !isNaN(Number(remote[k]))) {
          cache[String(k)] = Number(remote[k]);
        }
      }
      try {
        localStorage.setItem('clasura_initial_odds', JSON.stringify(cache));
      } catch(e) {}
    }
  }).catch(function() {});
}

function flushInitialOddsToRemote() {
  if (!_initialOddsPendingSave) return;
  _initialOddsPendingSave = false;
  var cache = getInitialOddsCache();
  sbFetch('team_stats?team_name=eq.__system_initial_odds__', {
    method: 'PATCH',
    body: {
      team_name: '__system_initial_odds__',
      league: 'SYSTEM',
      raw_data: cache
    }
  }).catch(function() {});
}

function getStoredInitialOdd(id) {
  if (!id) return null;
  var cache = getInitialOddsCache();
  var v = cache[String(id)];
  return (v != null && !isNaN(Number(v))) ? Number(v) : null;
}

function storeInitialOdd(id, odd, forceRemote) {
  if (!id || odd == null || isNaN(Number(odd))) return;
  var cache = getInitialOddsCache();
  var changed = false;
  if (cache[String(id)] == null) {
    cache[String(id)] = Number(odd);
    changed = true;
  }
  if (changed || forceRemote) {
    _initialOddsPendingSave = true;
    try {
      localStorage.setItem('clasura_initial_odds', JSON.stringify(cache));
    } catch(e) {}
    if (forceRemote) {
      flushInitialOddsToRemote();
    } else {
      if (_initialOddsSaveTimer) clearTimeout(_initialOddsSaveTimer);
      _initialOddsSaveTimer = setTimeout(flushInitialOddsToRemote, 2000);
    }
  }
}

window.getStoredInitialOdd = getStoredInitialOdd;
window.storeInitialOdd = storeInitialOdd;
window.loadRemoteInitialOdds = loadRemoteInitialOdds;

// İlk açılışta arka planda da çek
loadRemoteInitialOdds();

var SUPABASE_HAS_INITIAL_ODD = false;
function checkSupabaseInitialOddCol() {
  sbFetch('proposals?select=initial_odd&limit=1').then(function() {
    SUPABASE_HAS_INITIAL_ODD = true;
    window.SUPABASE_HAS_INITIAL_ODD = true;
  }).catch(function() {
    SUPABASE_HAS_INITIAL_ODD = false;
    window.SUPABASE_HAS_INITIAL_ODD = false;
  });
}
checkSupabaseInitialOddCol();

function mapProposal(row,voteMap){
  var ups=[],downs=[];
  if(Array.isArray(row.proposal_votes)){
    row.proposal_votes.forEach(function(pv){
      if(pv.kind==='up')ups.push(pv.member_name);
      else downs.push(pv.member_name);
    });
  }else if(voteMap&&voteMap[row.id]){
    ups=voteMap[row.id].ups||[];
    downs=voteMap[row.id].downs||[];
  }
  var curOdd = Number(row.odd) || 1;
  var initOdd = (row.initial_odd != null && !isNaN(Number(row.initial_odd)))
    ? Number(row.initial_odd)
    : (getStoredInitialOdd(row.id) || curOdd);
  storeInitialOdd(row.id, initOdd);
  return{
    id:row.id,date:row.date,by:row.by_name,also:row.also||[],
    createdAt:row.created_at?new Date(row.created_at).getTime():0,
    match:row.match,league:row.league||'',ko:row.ko,cls:row.cls,
    market:row.market,pick:row.pick,odd:curOdd,
    initialOdd:initOdd,
    eventId:row.event_id,mktI:row.mkt_i,no:row.no,
    comment:row.comment||'',
    result:row.result||(row.cls==='won'||row.cls==='lost'?row.cls:null),
    votes:ups,downs:downs
  };
}
function mapCoupon(row){
  var sels=row.selections||[];
  if(typeof sels==='string'){try{sels=JSON.parse(sels);}catch(e){sels=[];}}
  if(!Array.isArray(sels))sels=[];
  var isSys=String(row.type||'').startsWith('sistem');
  var sysObj=null;
  if(isSys){
    var parts=String(row.type).split(':');
    var lvls=parts[1]?parts[1].split(',').map(Number).filter(Boolean):[];
    var mult=parts[2]?Number(parts[2]):1;
    sysObj={isSystem:true,levels:lvls,multiplier:mult};
  }
  return{
    id:row.id,date:row.date,type:row.type,stake:Number(row.stake)||0,
    override:row.override||null,
    createdAt:row.created_at?new Date(row.created_at).getTime():0,
    createdBy:row.created_by,selections:sels,
    isSystem:isSys,system:sysObj
  };
}
/** Kupon bacaklarına öneri also[] bilgisini yaz (eski kayıtlar / eksik also). */
function enrichCouponsFromProposals(coupons,proposals){
  var byId={};
  (proposals||[]).forEach(function(p){if(p&&p.id)byId[p.id]=p;});
  (coupons||[]).forEach(function(c){
    (c.selections||[]).forEach(function(s){
      var p=s.propId?byId[s.propId]:null;
      if(!p&&!(s.also&&s.also.length))return;
      var names=[],seen={};
      function add(n){n=(n||'').trim();if(!n||seen[n])return;seen[n]=1;names.push(n);}
      add(s.by);(s.also||[]).forEach(add);
      if(p){add(p.by);(p.also||[]).forEach(add);}
      if(names.length){s.by=names[0];s.also=names.slice(1);}
    });
  });
  return coupons;
}
function mapAdj(row){
  return{id:row.id,date:row.date,amount:Number(row.amount)||0,note:row.note||'',by:row.by_name};
}
function sbBootstrap(){
  var today = (typeof todayStr==='function') ? todayStr() : new Date().toISOString().slice(0,10);
  return Promise.all([
    sbFetch('settings?id=eq.1&select=*').catch(function(){return [];}),
    sbRpc('list_members',{}).catch(function(){return [];}),
    sbFetch('proposals?select=*,proposal_votes(*)&order=created_at.desc').catch(function(){return [];}),
    loadRemoteInitialOdds().catch(function(){return null;}),
    sbFetch('coupons?select=*&order=date.desc').catch(function(){return [];}),
    sbFetch('adjustments?select=*&order=date.desc').catch(function(){return [];}),
    sbFetch('analytics_events?event_type=eq.votes_revealed&target_label=eq.' + encodeURIComponent(today) + '&user_name=neq.TestAgent&select=*&limit=1').catch(function(){return [];}),
    sbFetch('agent_comments?select=*').catch(function(){return [];})
  ]).then(function(res){
    var settingsRow=(res[0]&&res[0][0])||{start_balance:88000};
    var members=res[1]||[];
    var proposals=(res[2]||[]).map(function(r){return mapProposal(r);});
    var coupons=enrichCouponsFromProposals((res[4]||[]).map(mapCoupon), proposals);
    var revRow=(res[6]&&res[6][0])||null;
    var votesRevealed = revRow ? {
      day: revRow.target_label,
      by: revRow.user_name || 'Biri',
      at: revRow.created_at
    } : null;
    var agentComments = {};
    (res[7]||[]).forEach(function(row){
      if(row && row.proposal_id) agentComments[row.proposal_id] = row;
    });
    if(typeof APP !== 'undefined' && APP){
      APP.agentComments = agentComments;
    }
    var bootData = {
      settings:{start:Number(settingsRow.start_balance)||0,members:members,hasPin:true},
      proposals:proposals,
      coupons:coupons,
      adjustments:(res[5]||[]).map(mapAdj),
      votesRevealed:votesRevealed,
      agentComments:agentComments
    };
    if (bootData.proposals && bootData.proposals.length > 0) {
      try {
        localStorage.setItem('clasura_cached_state_v2', JSON.stringify(bootData));
      } catch(e) {}
    }
    return bootData;
  });
}
function rpc(fn){
  var args=Array.prototype.slice.call(arguments,1);
  document.getElementById('busy').style.display='block';
  var p;
  if(fn==='bootstrap')p=sbBootstrap();
  else if(fn==='checkPin')p=Promise.resolve(false); // kişisel PIN: check_member_pin kullanılır
  else if(fn==='getLiveScores')p=Promise.resolve({});
  else p=Promise.reject(new Error('rpc yok: '+fn));
  return p.then(function(v){document.getElementById('busy').style.display='none';return v;})
    .catch(function(e){document.getElementById('busy').style.display='none';throw e;});
}
function rpcSilent(fn){return rpc.apply(null,arguments);}
function getProposal(id){
  for(var i=0;i<S.proposals.length;i++){if(S.proposals[i].id===id)return S.proposals[i];}
  return null;
}
function isVotesRevealedToday(){
  var today = (typeof todayStr==='function') ? todayStr() : new Date().toISOString().slice(0,10);
  if (S && S.votesRevealed && S.votesRevealed.day === today) {
    return true;
  }
  try {
    if (localStorage.getItem('kk-votes-revealed-day') === today) return true;
  } catch(e){}
  return false;
}

function areProposalVotesNaturallyOpen(customDate){
  var d = customDate || new Date();
  try {
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      var formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Istanbul',
        hourCycle: 'h23',
        weekday: 'short',
        hour: 'numeric'
      });
      var parts = formatter.formatToParts(d);
      var weekday = '', hour = -1;
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === 'weekday') weekday = parts[i].value;
        if (parts[i].type === 'hour') hour = parseInt(parts[i].value, 10);
      }
      if (weekday && hour >= 0) {
        var isWk = (weekday === 'Sat' || weekday === 'Sun');
        return isWk ? (hour >= 13) : (hour >= 18);
      }
    }
  } catch(e){}
  var dow = d.getDay();
  var h = d.getHours();
  var isWeekend = (dow === 0 || dow === 6);
  return isWeekend ? (h >= 13) : (h >= 18);
}

function areProposalVotesVisible(customDate){
  if(isVotesRevealedToday()) return true;
  return areProposalVotesNaturallyOpen(customDate);
}
if(typeof window!=='undefined'){
  window.isVotesRevealedToday = isVotesRevealedToday;
  window.areProposalVotesNaturallyOpen = areProposalVotesNaturallyOpen;
  window.areProposalVotesVisible = areProposalVotesVisible;
}

function propBadgesHtml(p){
  var votes=p.votes||[],downs=p.downs||[];
  var showVotes=(typeof areProposalVotesVisible==='function')?areProposalVotesVisible():true;
  var badge='';
  if(showVotes){
    badge=votes.length>=6?'<span class="pill highconf">Yüksek Güven</span>':(votes.length===5?'<span class="pill banko">Güven</span>':'');
    if(downs.length>=3)badge+=' <span class="pill macau">Macau Alert</span>';
  }
  if(p.ko&&p.ko*1000<=Date.now())badge+=' <span class="pill lost">Başladı</span>';
  return badge;
}
function voteRosterHtml(votes,downs){
  if(typeof areProposalVotesVisible==='function' && !areProposalVotesVisible()) return '';
  var ups=votes||[],dns=downs||[];
  if(!ups.length&&!dns.length)return '';
  function chips(list,kind){
    return list.map(function(n){
      var me=(ME&&ME.name&&n===ME.name)?' me':'';
      return '<span class="vote-chip '+kind+me+'">'+esc(n)+'</span>';
    }).join('');
  }
  var html='';
  if(ups.length){
    html+='<div class="vote-line up"><ion-icon class="vl-icon" name="thumbs-up"></ion-icon><div class="vote-chips">'+chips(ups,'up')+'</div></div>';
  }
  if(dns.length){
    html+='<div class="vote-line down"><ion-icon class="vl-icon" name="thumbs-down"></ion-icon><div class="vote-chips">'+chips(dns,'down')+'</div></div>';
  }
  return html;
}
function voteBtnHtml(kind,count,on,started){
  var icon=kind==='up'?'thumbs-up-outline':'thumbs-down-outline';
  var showVotes=(typeof areProposalVotesVisible==='function')?areProposalVotesVisible():true;
  var countHtml=showVotes?'<span class="vcount">'+count+'</span>':'';
  var title=showVotes?'':' title="Oylar haftaiçi 18:00, haftasonu 13:00\'te açılır"';
  return '<button type="button" class="votebtn '+kind+(on?' on':'')+(showVotes?'':' votes-hidden')+'"'+(started?' disabled':'')+title+'>'+
    '<ion-icon name="'+icon+'"></ion-icon>'+countHtml+'</button>';
}
function patchPropCard(p){
  var box=document.querySelector('.prop[data-id="'+p.id+'"]');
  if(!box)return;
  var votes=p.votes||[],downs=p.downs||[];
  var mine=votes.indexOf(ME.name)>=0,mineDown=downs.indexOf(ME.name)>=0;
  var started=p.ko&&p.ko*1000<=Date.now();
  var up=box.querySelector('.votebtn.up'),down=box.querySelector('.votebtn.down');
  if(!up||!down)return;
  var showVotes=(typeof areProposalVotesVisible==='function')?areProposalVotesVisible():true;
  up.className='votebtn up'+(mine?' on':'')+(showVotes?'':' votes-hidden');
  down.className='votebtn down'+(mineDown?' on':'')+(showVotes?'':' votes-hidden');
  var upCount=up.querySelector('.vcount'),downCount=down.querySelector('.vcount');
  if(showVotes){
    if(upCount) upCount.textContent=String(votes.length);
    else up.insertAdjacentHTML('beforeend','<span class="vcount">'+votes.length+'</span>');
    if(downCount) downCount.textContent=String(downs.length);
    else down.insertAdjacentHTML('beforeend','<span class="vcount">'+downs.length+'</span>');
    up.title='';
    down.title='';
  } else {
    if(upCount) upCount.remove();
    if(downCount) downCount.remove();
    up.title="Oylar haftaiçi 18:00, haftasonu 13:00'te açılır";
    down.title="Oylar haftaiçi 18:00, haftasonu 13:00'te açılır";
  }
  up.disabled=!!started;down.disabled=!!started;
  var roster=box.querySelector('.vote-roster');
  if(roster)roster.innerHTML=voteRosterHtml(votes,downs);
  var badges=box.querySelector('.prop-badges'),bhtml=propBadgesHtml(p);
  if(bhtml){
    if(badges)badges.innerHTML=bhtml;
    else box.querySelector('.prop-title').insertAdjacentHTML('beforeend','<div class="prop-badges">'+bhtml+'</div>');
  }else if(badges)badges.remove();
}
function applyVoteToggle(id,name,isDown){
  var pr=getProposal(id);
  if(!pr)return false;
  var v=pr.votes||[],dn=pr.downs||[];
  var main=isDown?dn:v,other=isDown?v:dn;
  var ix=main.indexOf(name);
  if(ix>=0)main.splice(ix,1);
  else{
    main.push(name);
    var ox=other.indexOf(name);
    if(ox>=0)other.splice(ox,1);
  }
  pr.votes=v;pr.downs=dn;
  return true;
}
// _votePending: id → {name, kind, removing}
// Tüm votes array'i değil, sadece kullanıcının aksiyonu saklanır.
// softRefreshFromServer bunu sunucu verisine uygular → diğer oylar zarar görmez.
var _votePending={};
function voteMutate(action,payload){
  if(!ME.name){toast('Önce giriş yap');showLogin();return;}
  if(!payload||!payload.id)return;
  var pr0=getProposal(payload.id);
  if(!pr0)return;

  var snapVotes=(pr0.votes||[]).slice();
  var snapDowns=(pr0.downs||[]).slice();
  var kind=action==='toggleDown'?'down':'up';
  // Kullanıcı zaten bu yönde oy vermiş mi? (toggle off mu?)
  var arr=kind==='up'?snapVotes:snapDowns;
  var removing=arr.indexOf(ME.name)>=0;

  // Oy limiti: Kendi önerisi hariç diğer önerilere Banko, Plase, Sürpriz
  if(!removing && !isOnProposalAsMe(pr0)){
    var cat=proposalCategory(pr0).k;
    var catTitle=proposalCategory(pr0).t;
    var dayKey=matchDayKey(pr0);
    var dayLbl=matchDayLabel(dayKey);
    var myProps=myProposalsOnMatchDayByCategory(dayKey,cat);
    var maxUpvotes=(myProps===0)?5:3;
    if(kind==='up'){
      var curVotes=myVotesOnMatchDayByCategory(dayKey,cat);
      if(curVotes>=maxUpvotes){
        if(myProps===0){
          toast(dayLbl+' maçları için '+catTitle+' kategorisinde öneri sunmadığın için tanımlanan 5 like hakkının tamamını kullandın!');
        } else {
          toast(dayLbl+' maçları için '+catTitle+' kategorisinde en fazla 3 öneriye oy verebilirsin!');
        }
        return;
      }
    } else {
      var MAX_DOWNS=3;
      var curDowns=myDownsOnMatchDayByCategory(dayKey,cat);
      if(curDowns>=MAX_DOWNS){
        toast(dayLbl+' maçları için '+catTitle+' kategorisinde en fazla '+MAX_DOWNS+' ret oyu verebilirsin!');
        return;
      }
    }
  }

  if(!applyVoteToggle(payload.id,payload.name,action==='toggleDown'))return;
  var pr=getProposal(payload.id);
  if(pr)patchPropCard(pr);
  var pid=payload.id;
  // Aksiyonu kaydet (tüm votes yerine sadece ne yapıldığı)
  _votePending[pid]={name:ME.name,kind:kind,removing:removing};
  sbRpc('toggle_vote',{p_proposal_id:pid,p_name:ME.name,p_kind:kind}).then(function(res){
    var data=Array.isArray(res)?res[0]:res;
    var cur=getProposal(pid);
    if(cur&&data&&(Array.isArray(data.ups)||Array.isArray(data.downs))){
      // RPC'den gelen kesin sunucu verisi — doğrudan uygula
      cur.votes=data.ups||[];
      cur.downs=data.downs||[];
      patchPropCard(cur);
    } else {
      fetchVotesForProposal(pid).catch(function(){});
    }
  }).catch(function(e){
    var p2=getProposal(pid);
    if(p2){p2.votes=snapVotes;p2.downs=snapDowns;patchPropCard(p2);}
    toast('Oy kaydedilemedi: '+(e.message||e));
  }).then(function(){delete _votePending[pid];});
}

function proposalToRow(p){
  var initOdd = Number(p.initialOdd != null ? p.initialOdd : p.odd) || 1;
  storeInitialOdd(p.id, initOdd, true);
  var row = {
    id:String(p.id),date:p.date||null,by_name:p.by,also:p.also||[],
    created_at:p.createdAt?new Date(p.createdAt).toISOString():new Date().toISOString(),
    match:p.match,league:p.league||'',ko:p.ko!=null?Number(p.ko):null,cls:p.cls||null,
    market:p.market,pick:p.pick,odd:Number(p.odd)||1,
    event_id:p.eventId!=null?Number(p.eventId):null,
    mkt_i:p.mktI!=null?Number(p.mktI):null,
    no:p.no!=null?Number(p.no):null,
    comment:String(p.comment||'').trim()
  };
  if (SUPABASE_HAS_INITIAL_ODD) {
    row.initial_odd = initOdd;
  }
  return row;
}
function couponToRow(c){
  return{
    id:String(c.id),date:c.date,type:c.type||'banko',stake:Number(c.stake)||0,
    override:c.override||null,
    created_at:c.createdAt?new Date(c.createdAt).toISOString():new Date().toISOString(),
    created_by:c.createdBy||null,selections:c.selections||[]
  };
}
function findSameProposal(s){
  if(!s)return null;
  for(var i=0;i<(S.proposals||[]).length;i++){
    var p=S.proposals[i];
    if(s.eventId!=null&&p.eventId!=null&&s.eventId!==''&&p.eventId!==''){
      if(Number(p.eventId)===Number(s.eventId)&&Number(p.mktI)===Number(s.mktI)&&Number(p.no)===Number(s.no))return p;
    }
    if(p.match&&s.match&&p.pick&&s.pick){
      var pm=String(p.match).replace(/–/g,'-').trim().toLowerCase();
      var sm=String(s.match).replace(/–/g,'-').trim().toLowerCase();
      var pp=String(p.pick).trim().toLowerCase();
      var sp=String(s.pick).trim().toLowerCase();
      var pMkt=String(p.market||'').trim().toLowerCase();
      var sMkt=String(s.market||'').trim().toLowerCase();
      if(pm===sm&&pp===sp&&(!pMkt||!sMkt||pMkt===sMkt))return p;
    }
  }
  return null;
}
function isOnProposal(p,name){
  if(!p||!name)return false;
  if(p.by===name)return true;
  return (p.also||[]).indexOf(name)>=0;
}
function maxUpvotesForMe(dayKey, catKey){
  if(!ME.name||!dayKey)return 3;
  var myProps=myProposalsOnMatchDayByCategory(dayKey,catKey);
  return (myProps===0)?5:3;
}
var DAILY_PROPOSAL_LIMIT=6;
var CATEGORY_PROP_LIMIT=2;
var CATEGORY_VOTE_LIMIT=2;

function matchDayKey(item){
  if(!item)return todayStr();
  if(item.cls==='uzun'&&!item.ko)return 'uzun';
  if(item.ko!=null&&item.ko!=='')return dstr(new Date(Number(item.ko)*1000));
  if(item.date)return String(item.date).slice(0,10);
  return todayStr();
}
function matchDayLabel(dayKey){
  if(dayKey==='uzun')return 'uzun vadeli';
  var parts=String(dayKey).split('-');
  if(parts.length!==3)return dayKey;
  var d=new Date(Number(parts[0]),Number(parts[1])-1,Number(parts[2]));
  return d.toLocaleDateString('tr-TR',{day:'numeric',month:'long'});
}
function quotaFocusDay(){
  if(typeof dayFilter!=='undefined'&&dayFilter==='tomorrow')return dstr(new Date(Date.now()+864e5));
  return todayStr();
}
function isOnProposalAsMe(p){
  return !!(p&&ME.name&&(p.by===ME.name||(p.also||[]).indexOf(ME.name)>=0));
}
function myProposalsOnMatchDay(dayKey){
  if(!ME.name||!dayKey)return 0;
  return (S.proposals||[]).filter(function(p){
    return isOnProposalAsMe(p)&&matchDayKey(p)===dayKey;
  }).length;
}
function myProposalsOnMatchDayByCategory(dayKey, catKey){
  if(!ME.name||!dayKey)return 0;
  return (S.proposals||[]).filter(function(p){
    if(!isOnProposalAsMe(p)||matchDayKey(p)!==dayKey)return false;
    var pk=proposalCategory(p).k;
    return pk===catKey;
  }).length;
}
function myVotesOnMatchDayByCategory(dayKey, catKey){
  if(!ME.name||!dayKey)return 0;
  return (S.proposals||[]).filter(function(p){
    if(isOnProposalAsMe(p))return false; // Kendi önerileri hariç
    if(proposalKickoffPassed(p))return false;
    if(matchDayKey(p)!==dayKey)return false;
    var pk=proposalCategory(p).k;
    if(pk!==catKey)return false;
    return (p.votes||[]).indexOf(ME.name)>=0;
  }).length;
}
function myDownsOnMatchDayByCategory(dayKey, catKey){
  if(!ME.name||!dayKey)return 0;
  return (S.proposals||[]).filter(function(p){
    if(isOnProposalAsMe(p))return false; // Kendi önerileri hariç
    if(proposalKickoffPassed(p))return false;
    if(matchDayKey(p)!==dayKey)return false;
    var pk=proposalCategory(p).k;
    if(pk!==catKey)return false;
    return (p.downs||[]).indexOf(ME.name)>=0;
  }).length;
}
function proposeSlotsLeftForDay(dayKey){
  var cats=['banko','plase','surpriz'];
  var totalLeft=0;
  cats.forEach(function(c){
    totalLeft+=Math.max(0,CATEGORY_PROP_LIMIT-myProposalsOnMatchDayByCategory(dayKey,c));
  });
  return totalLeft;
}
function proposeSlotsDetailForDay(dayKey){
  var bLeft=Math.max(0,CATEGORY_PROP_LIMIT-myProposalsOnMatchDayByCategory(dayKey,'banko'));
  var pLeft=Math.max(0,CATEGORY_PROP_LIMIT-myProposalsOnMatchDayByCategory(dayKey,'plase'));
  var sLeft=Math.max(0,CATEGORY_PROP_LIMIT-myProposalsOnMatchDayByCategory(dayKey,'surpriz'));
  return {banko:bLeft,plase:pLeft,surpriz:sLeft,total:bLeft+pLeft+sLeft};
}
function neededByDayAndCat(sels){
  var map={};
  (sels||[]).forEach(function(s){
    var day=matchDayKey(s);
    var cat=proposalCategory(s).k;
    if(!map[day])map[day]={};
    map[day][cat]=(map[day][cat]||0)+1;
  });
  return map;
}
function countNeededProposals(sels){
  var n=0,by=neededByDayAndCat(sels);
  Object.keys(by).forEach(function(d){
    Object.keys(by[d]).forEach(function(c){n+=by[d][c];});
  });
  return n;
}
function assertCanProposeSels(sels){
  if(!ME.name){toast('Önce giriş yap');showLogin();return false;}
  if(!sels||!sels.length)return true;
  // 0. Oran tabanı: 1.35 altı oran önerilemez (24 Ara 2026)
  for(var q=0;q<sels.length;q++){
    var qo=numOdd(sels[q]&&sels[q].odd);
    if(qo>0&&Math.round(qo*100)<135){
      toast('1.35 altı oran önerilemez: '+(sels[q].match||'')+' ('+fmtOdd(qo)+')');
      return false;
    }
  }
  // 1. Zaten havuzda olan bir bahis başka biri veya kendisi tarafından tekrar önerilemez
  for(var k=0;k<sels.length;k++){
    var s=sels[k];
    var exist=findSameProposal(s);
    if(exist){
      if(exist.by===ME.name||(exist.also||[]).indexOf(ME.name)>=0){
        toast('Bu seçim zaten önerilerinde mevcut: '+(s.match||'')+' ('+(s.pick||'')+')');
      } else {
        toast('Bu bahis zaten '+exist.by+' tarafından önerilmiş: '+(s.match||'')+' ('+(s.pick||'')+')! Oy vererek destekleyebilirsin.');
      }
      return false;
    }
  }
  // 2. Kategori limitleri ve like kontrolü
  var map=neededByDayAndCat(sels);
  var days=Object.keys(map);
  if(!days.length)return true;
  for(var i=0;i<days.length;i++){
    var day=days[i];
    var cats=Object.keys(map[day]);
    for(var j=0;j<cats.length;j++){
      var cat=cats[j];
      var need=map[day][cat];
      var used=myProposalsOnMatchDayByCategory(day,cat);
      var left=Math.max(0,CATEGORY_PROP_LIMIT-used);
      var catLabel=(cat==='banko'?'Banko':(cat==='plase'?'Plase':(cat==='surpriz'?'Sürpriz':'Uzun Vadeli')));
      if(left<=0){
        toast(matchDayLabel(day)+' maçları için '+catLabel+' öneri hakkın doldu (maksimum '+CATEGORY_PROP_LIMIT+').');
        return false;
      }
      if(need>left){
        toast(matchDayLabel(day)+' için '+catLabel+' kategorisinde en fazla '+CATEGORY_PROP_LIMIT+' öneri yapabilirsin. Kalan: '+left+', seçimin: '+need+'.');
        return false;
      }
      // Like kontrolü: Eğer bu kategoride hiç öneri sunulmadığı için 4 veya 5 like verildiyse;
      // Yeni öneri eklemek like sınırını 3'e düşürür. Bu yüzden beğeni sayısı 3'ü aşıyorsa uyar.
      var curVotes=myVotesOnMatchDayByCategory(day,cat);
      if(curVotes>3){
        toast(matchDayLabel(day)+' için '+catLabel+' kategorisinde '+curVotes+' beğeni hakkını kullandın. Yeni öneri eklemek için beğenilerini 3\'e düşürmelisin.');
        return false;
      }
    }
  }
  return true;
}
function assertCanProposeItem(item){
  return assertCanProposeSels([item]);
}
function ensureProposerUpvote(proposalId, name){
  if(!proposalId||!name)return Promise.resolve();
  var q='proposal_votes?proposal_id=eq.'+encodeURIComponent(proposalId)+
    '&member_name=eq.'+encodeURIComponent(name)+'&select=kind';
  return sbFetch(q).then(function(rows){
    var cur=rows&&rows[0];
    if(cur&&cur.kind==='up')return;
    if(cur&&cur.kind==='down'){
      return sbFetch(
        'proposal_votes?proposal_id=eq.'+encodeURIComponent(proposalId)+
        '&member_name=eq.'+encodeURIComponent(name),
        {method:'PATCH',headers:{Prefer:'return=minimal'},body:{kind:'up'}}
      );
    }
    return sbFetch('proposal_votes?on_conflict=proposal_id,member_name',{
      method:'POST',
      headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
      body:{proposal_id:String(proposalId),member_name:name,kind:'up'}
    });
  }).catch(function(){
    // Son çare: toggle yalnızca oy yoksa ekler; varsa up ise tekrar basma
    return sbFetch(q).then(function(rows){
      if(rows&&rows.length)return;
      return sbRpc('toggle_vote',{p_proposal_id:String(proposalId),p_name:name,p_kind:'up'});
    }).catch(function(){});
  });
}
function triggerAgentComment(proposalId){
  if(!proposalId || typeof SB_URL==='undefined' || !SB_URL) return;
  if(typeof APP!=='undefined' && APP){
    APP.agentComments = APP.agentComments || {};
    APP.agentComments[proposalId] = {
      proposal_id: proposalId,
      status: 'pending',
      yazildi: new Date().toISOString()
    };
  }
  if(typeof renderProps==='function'){ try{ renderProps(); }catch(e){} }
  fetch(SB_URL + '/functions/v1/agent-comment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SB_KEY,
      'Authorization': 'Bearer ' + SB_KEY
    },
    body: JSON.stringify({ proposal_id: proposalId })
  }).then(function(r){
    return r.json().catch(function(){ return null; }).then(function(d){ return { ok: r.ok, data: d }; });
  }).then(function(res){
    if(res && res.ok && res.data && res.data.comment){
      if(typeof APP!=='undefined' && APP){
        APP.agentComments = APP.agentComments || {};
        APP.agentComments[proposalId] = res.data.comment;
      }
      if(typeof renderProps==='function'){ try{ renderProps(); }catch(e){} }
      if(res.data.comment.status === 'ready' && typeof toast === 'function'){
        toast('🤖 Agent yorumu hazır');
      }
    }else{
      if(typeof APP!=='undefined' && APP && APP.agentComments && APP.agentComments[proposalId] && APP.agentComments[proposalId].status === 'pending'){
        delete APP.agentComments[proposalId];
      }
      if(typeof renderProps==='function'){ try{ renderProps(); }catch(e){} }
      if(res && res.data && res.data.error){
        console.warn('[CLASURA] agent-comment hatası:', res.data.error);
      }
    }
  }).catch(function(err){
    if(typeof APP!=='undefined' && APP && APP.agentComments && APP.agentComments[proposalId] && APP.agentComments[proposalId].status === 'pending'){
      delete APP.agentComments[proposalId];
    }
    if(typeof renderProps==='function'){ try{ renderProps(); }catch(e){} }
    console.warn('[CLASURA] agent-comment çağrılamadı:', err);
  });
}
if(typeof window!=='undefined'){ window.triggerAgentComment = triggerAgentComment; }

function mutate(action,payload){
  document.getElementById('busy').style.display='block';
  var p=Promise.resolve();
  var addMeta=null;
  if(action==='addProposal'){
    var row=proposalToRow(payload);
    var pj={
      id:row.id,date:row.date,by:row.by_name,also:row.also,createdAt:row.created_at,
      match:row.match,league:row.league,ko:row.ko,cls:row.cls,
      market:row.market,pick:row.pick,odd:row.odd,
      initialOdd:Number(payload.initialOdd != null ? payload.initialOdd : payload.odd) || 1,
      eventId:row.event_id,mktI:row.mkt_i,no:row.no,
      comment:row.comment||''
    };
    p=sbRpc('add_proposal',{p:pj}).then(function(res){
      addMeta=res;
      var id=res&&res.id;
      var isNew = !!(id && !res.merged);
      var isBot = /clasura\s*ai/i.test(String(pj.by||'')) || String(pj.by||'').indexOf('🤖')>=0;
      var isStarted = !!(pj.ko && Number(pj.ko)*1000 <= Date.now());
      return ensureProposerUpvote(id, pj.by).then(function(){return sbBootstrap();}).then(function(boot){
        if(isNew && !isBot && !isStarted){
          setTimeout(function(){ triggerAgentComment(id); }, 50);
        }
        return boot;
      });
    });
  }else if(action==='delProposal'){
    p=sbFetch('proposals?id=eq.'+encodeURIComponent(payload.id),{method:'DELETE',headers:{Prefer:'return=minimal'}})
      .then(function(){return sbBootstrap();});
  }else if(action==='setProposalComment'){
    p=sbFetch('proposals?id=eq.'+encodeURIComponent(payload.id),{
      method:'PATCH',headers:{Prefer:'return=minimal'},
      body:{comment:String(payload.comment||'').trim()}
    }).then(function(){return sbBootstrap();});
  }else if(action==='saveCoupon'||action==='updateCoupon'){
    p=sbFetch('coupons?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:couponToRow(payload)})
      .then(function(){return sbBootstrap();});
  }else if(action==='delCoupon'){
    p=sbFetch('coupons?id=eq.'+encodeURIComponent(payload.id),{method:'DELETE',headers:{Prefer:'return=minimal'}})
      .then(function(){return sbBootstrap();});
  }else if(action==='addAdj'){
    p=sbFetch('adjustments?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:{
      id:String(payload.id),date:payload.date,amount:Number(payload.amount)||0,note:payload.note||'',by_name:payload.by||null
    }}).then(function(){return sbBootstrap();});
  }else if(action==='delAdj'){
    p=sbFetch('adjustments?id=eq.'+encodeURIComponent(payload.id),{method:'DELETE',headers:{Prefer:'return=minimal'}})
      .then(function(){return sbBootstrap();});
  }else if(action==='saveSettings'){
    p=sbFetch('settings?id=eq.1',{method:'PATCH',headers:{Prefer:'return=minimal'},body:{start_balance:Number(payload.start)||0,updated_at:new Date().toISOString()}})
      .then(function(){return sbBootstrap();});
  }else{
    p=Promise.reject(new Error('Bilinmeyen action: '+action));
  }
  return p.then(function(delta){
    document.getElementById('busy').style.display='none';
    if(delta){S=delta;renderAll();if(addMeta)delta._addMeta=addMeta;}
    return delta;
  }).catch(function(e){
    document.getElementById('busy').style.display='none';
    toast('Hata: '+(e.message||e));
    throw e;
  });
}

/* =================== [MODULE: accounting.js] =================== */
"use strict";
/* ============ HESAP VE SİSTEM KUPON MATEMATİĞİ ============ */
function mathChoose(n, k){
  if(k < 0 || k > n) return 0;
  if(k === 0 || k === n) return 1;
  if(k > n / 2) k = n - k;
  var res = 1;
  for(var i = 1; i <= k; i++){
    res = (res * (n - i + 1)) / i;
  }
  return Math.round(res);
}

function getCombinations(arr, k){
  if(k === 0) return [[]];
  if(!arr || arr.length < k) return [];
  var result = [];
  function backtrack(start, current){
    if(current.length === k){
      result.push(current.slice());
      return;
    }
    for(var i = start; i < arr.length; i++){
      current.push(arr[i]);
      backtrack(i + 1, current);
      current.pop();
    }
  }
  backtrack(0, []);
  return result;
}

function isSystemCoupon(c){
  if(!c) return false;
  if(c.isSystem || (c.system && c.system.isSystem)) return true;
  var t = String(c.type || '');
  return t.startsWith('sistem');
}

function parseSystemConfig(c){
  if(!c) return null;
  var sels = c.selections || [];
  var bankos = sels.filter(function(s){ return !!s.banko; });
  var nonBankos = sels.filter(function(s){ return !s.banko; });
  
  var levels = [];
  var mult = 1;
  
  if(c.system && Array.isArray(c.system.levels)){
    levels = c.system.levels.map(Number).filter(function(x){ return !isNaN(x) && x > 0; });
    mult = Number(c.system.multiplier) || 1;
  } else if(String(c.type || '').startsWith('sistem')){
    var parts = String(c.type).split(':');
    if(parts[1]){
      levels = parts[1].split(',').map(Number).filter(function(x){ return !isNaN(x) && x > 0; });
    }
    if(parts[2]){
      mult = Number(parts[2]) || 1;
    }
  } else if(sels.length && sels[0]._sys){
    levels = (sels[0]._sys.levels || []).map(Number);
    mult = Number(sels[0]._sys.mult) || 1;
  }

  if(!levels.length && sels.length){
    levels = [sels.length];
  }

  return {
    levels: levels.sort(function(a,b){ return a - b; }),
    multiplier: Math.max(1, mult),
    bankos: bankos,
    nonBankos: nonBankos
  };
}

function evaluateSystemCoupon(c){
  var cfg = parseSystemConfig(c);
  if(!cfg) return null;
  
  var bankos = cfg.bankos;
  var nonBankos = cfg.nonBankos;
  var B = bankos.length;
  var mult = cfg.multiplier;
  var bankoLost = bankos.some(function(s){ return s.result === 'lost'; });
  
  var allColumns = [];
  cfg.levels.forEach(function(lvl){
    var k = lvl - B;
    if(k < 0 || k > nonBankos.length) return;
    var combs = getCombinations(nonBankos, k);
    combs.forEach(function(comb){
      allColumns.push(bankos.concat(comb));
    });
  });
  
  var totalCols = allColumns.length;
  var wonCols = 0;
  var lostCols = 0;
  var openCols = 0;
  var wonOddsSum = 0;
  
  if(bankoLost){
    lostCols = totalCols;
  } else {
    allColumns.forEach(function(col){
      var hasLost = col.some(function(s){ return s.result === 'lost'; });
      if(hasLost){
        lostCols++;
        return;
      }
      var allSettled = col.every(function(s){ return s.result === 'won' || s.result === 'void'; });
      if(allSettled){
        wonCols++;
        var colOdd = col.reduce(function(p, s){
          return p * (s.result === 'void' ? 1 : (Number(s.odd) || 1));
        }, 1);
        wonOddsSum += colOdd;
      } else {
        openCols++;
      }
    });
  }
  
  var wonPayout = wonOddsSum * mult;
  var stake = Number(c.stake) || (totalCols * mult);
  
  var status = 'open';
  if(c.override){
    status = c.override;
  } else if(bankoLost){
    status = 'lost';
  } else if(openCols === 0){
    status = wonCols > 0 ? 'won' : 'lost';
  } else {
    status = 'open';
  }
  
  return {
    totalColumns: totalCols,
    wonColumns: wonCols,
    lostColumns: lostCols,
    openColumns: openCols,
    wonOddsSum: wonOddsSum,
    wonPayout: wonPayout,
    stake: stake,
    status: status,
    multiplier: mult,
    levels: cfg.levels,
    bankoCount: B
  };
}

function couponPotentialWin(c){
  if(!isSystemCoupon(c)){
    var odds = couponOdds(c);
    var st = Number(c.stake) || 0;
    return { min: st * odds, max: st * odds, totalCols: 1 };
  }
  var cfg = parseSystemConfig(c);
  if(!cfg) return { min: 0, max: 0, totalCols: 0 };
  var bankos = cfg.bankos;
  var nonBankos = cfg.nonBankos;
  var B = bankos.length;
  var mult = cfg.multiplier;
  
  var bankoOddsProd = bankos.reduce(function(p, s){
    return p * (s.result === 'void' ? 1 : (Number(s.odd) || 1));
  }, 1);

  var minColWin = Infinity;
  var maxTotalWin = 0;
  var totalCols = 0;

  cfg.levels.forEach(function(lvl){
    var k = lvl - B;
    if(k < 0 || k > nonBankos.length) return;
    var combs = getCombinations(nonBankos, k);
    combs.forEach(function(comb){
      totalCols++;
      var colOdd = bankoOddsProd * comb.reduce(function(p, s){
        return p * (s.result === 'void' ? 1 : (Number(s.odd) || 1));
      }, 1);
      var colWin = colOdd * mult;
      maxTotalWin += colWin;
      if(colWin < minColWin) minColWin = colWin;
    });
  });

  if(totalCols === 0 || minColWin === Infinity) minColWin = 0;
  return { min: minColWin, max: maxTotalWin, totalCols: totalCols };
}

function couponOdds(c){
  if(isSystemCoupon(c)){
    var ev = evaluateSystemCoupon(c);
    if(ev){
      if(ev.wonColumns > 0) return ev.wonOddsSum;
      return 0;
    }
  }
  return c.selections.reduce(function(p,s){return p*(s.result==='void'?1:(Number(s.odd)||1));},1);
}

function couponStatus(c){
  if(c.override) return c.override;
  if(isSystemCoupon(c)){
    var ev = evaluateSystemCoupon(c);
    return ev ? ev.status : 'open';
  }
  var sels = c.selections;
  if(!sels || !sels.length) return 'open';
  if(sels.some(function(s){ return s.result === 'lost'; })) return 'lost';
  if(sels.every(function(s){ return s.result === 'void'; })) return 'void';
  if(sels.every(function(s){ return s.result === 'won' || s.result === 'void'; })) return 'won';
  return 'open';
}

function couponPnl(c){
  var st = couponStatus(c), stake = Number(c.stake) || 0;
  if(isSystemCoupon(c)){
    var ev = evaluateSystemCoupon(c);
    if(ev){
      stake = ev.stake;
      if(st === 'won') return ev.wonPayout - stake;
      if(st === 'lost') return -stake;
      if(st === 'void') return 0;
      return -stake;
    }
  }
  if(st === 'won') return stake * couponOdds(c) - stake;
  if(st === 'lost') return -stake;
  if(st === 'void') return 0;
  return -stake;
}
function balance(upTo){
  // Canlı ile aynı: start + düzeltmeler + kupon PnL
  // open/lost → −stake | won → stake×oran−stake | void → 0
  // upTo verilirse o günden önceki kayıtlar (Gün başı)
  var b=Number(S.settings.start)||0;
  (S.adjustments||[]).forEach(function(a){if(!upTo||a.date<upTo)b+=Number(a.amount)||0;});
  (S.coupons||[]).forEach(function(c){if(!upTo||c.date<upTo)b+=couponPnl(c);});
  return b;
}
function ledgerDelta(upTo){
  var d=0;
  (S.adjustments||[]).forEach(function(a){if(!upTo||a.date<upTo)d+=Number(a.amount)||0;});
  (S.coupons||[]).forEach(function(c){if(!upTo||c.date<upTo)d+=couponPnl(c);});
  return d;
}
/** Hedef güncel kasa için settings.start değerini hesapla (mevcut kasayı ezer). */
function startBalanceForTarget(target){
  return Math.round((Number(target)||0) - ledgerDelta());
}
function renderHeader(){
  var kasa=statsBalance();
  var balEl=document.getElementById('hdrBalance');
  if(balEl){
    balEl.textContent=fmtTL(kasa);
    balEl.classList.remove('up','down');
  }
  var exp=0,pot=0;
  statsCoupons().forEach(function(c){
    if(couponStatus(c)==='open'){
      var st=Number(c.stake)||0;
      exp+=st;
      if(isSystemCoupon(c)){
        pot += couponPotentialWin(c).max;
      } else {
        pot += st*couponOdds(c);
      }
    }
  });
  var openEl=document.getElementById('hdrOpen');
  var potEl=document.getElementById('hdrOpenPot');
  var sepEl=document.getElementById('hdrOpenSep');
  if(openEl){
    if(exp>0){
      openEl.textContent=fmtTL(exp);
      if(potEl){potEl.textContent=fmtTL(pot);potEl.hidden=false;}
      if(sepEl)sepEl.hidden=false;
    }else{
      openEl.textContent='—';
      if(potEl){potEl.textContent='';potEl.hidden=true;}
      if(sepEl)sepEl.hidden=true;
    }
  }
  var who=document.getElementById('whoami');
  if(who)who.textContent=ME.name?('Hoşgeldin '+ME.name+', Bol Şans'):'–';
  renderProposeQuota();
}
function renderProposeQuota(){
  var qEl=document.getElementById('buildQuota');
  var qVal=document.getElementById('buildQuotaVal');
  if(!qEl||!qVal)return;
  if(!ME.name){
    qEl.classList.remove('low','empty');
    qVal.textContent='–';
    qEl.title='Maç günü başına kalan öneri hakkı (Banko 2, Plase 2, Sürpriz 2)';
    return;
  }
  var day=quotaFocusDay();
  var d=(typeof proposeSlotsDetailForDay==='function')?proposeSlotsDetailForDay(day):null;
  var left=d?d.total:proposeSlotsLeftForDay(day);
  qVal.textContent=left+'/6';
  qEl.title=matchDayLabel(day)+' maçları kalan hak · '+(d?('Banko: '+d.banko+'/2, Plase: '+d.plase+'/2, Sürpriz: '+d.surpriz+'/2'):('kalan '+left));
  qEl.classList.toggle('empty',left<=0);
  qEl.classList.toggle('low',left>0&&left<=2);
}

/* =================== [MODULE: auth.js] =================== */
"use strict";
/* ============ GİRİŞ (PIN yok — isim seç, kalıcı hatırla) ============ */
function readPersistedName(){
  var n='';
  try{n=(localStorage.getItem('kk-name')||'').trim();}catch(e){}
  if(!n){try{n=(sessionStorage.getItem('kk-name')||'').trim();}catch(e){}}
  if(!n){
    try{
      var m=document.cookie.match(/(?:^|; )kk-name=([^;]*)/);
      if(m)n=decodeURIComponent(m[1]||'').trim();
    }catch(e){}
  }
  if(n){
    try{localStorage.setItem('kk-name',n);}catch(e){}
    try{sessionStorage.setItem('kk-name',n);}catch(e){}
  }
  return n||'';
}
function persistName(name){
  name=(name||'').trim();
  if(!name)return;
  try{localStorage.setItem('kk-name',name);localStorage.removeItem('kk-pin');}catch(e){}
  try{sessionStorage.setItem('kk-name',name);}catch(e){}
  try{document.cookie='kk-name='+encodeURIComponent(name)+';path=/;max-age=31536000;SameSite=Lax';}catch(e){}
  // IndexedDB yedek (Safari ITP / storage wipe’a karşı)
  try{
    if(window.indexedDB){
      var req=indexedDB.open('kk-auth',1);
      req.onupgradeneeded=function(){req.result.createObjectStore('kv');};
      req.onsuccess=function(){
        try{
          var db=req.result;
          var tx=db.transaction('kv','readwrite');
          tx.objectStore('kv').put(name,'name');
        }catch(e){}
      };
    }
  }catch(e){}
}
function clearPersistedName(){
  try{localStorage.removeItem('kk-name');localStorage.removeItem('kk-pin');}catch(e){}
  try{sessionStorage.removeItem('kk-name');}catch(e){}
  try{document.cookie='kk-name=;path=/;max-age=0';}catch(e){}
  try{
    if(window.indexedDB){
      var req=indexedDB.open('kk-auth',1);
      req.onupgradeneeded=function(){req.result.createObjectStore('kv');};
      req.onsuccess=function(){
        try{
          var db=req.result;
          var tx=db.transaction('kv','readwrite');
          tx.objectStore('kv').delete('name');
        }catch(e){}
      };
    }
  }catch(e){}
}
function readNameFromIdb(){
  return new Promise(function(resolve){
    try{
      if(!window.indexedDB){resolve('');return;}
      var req=indexedDB.open('kk-auth',1);
      req.onerror=function(){resolve('');};
      req.onupgradeneeded=function(){req.result.createObjectStore('kv');};
      req.onsuccess=function(){
        try{
          var db=req.result;
          var tx=db.transaction('kv','readonly');
          var g=tx.objectStore('kv').get('name');
          g.onsuccess=function(){resolve((g.result&&String(g.result).trim())||'');};
          g.onerror=function(){resolve('');};
        }catch(e){resolve('');}
      };
    }catch(e){resolve('');}
  });
}
function restoreSession(){
  ME.name=readPersistedName();
  ME.pin='';
}
function syncNativeLogin(logout){
  try{
    if(window.webkit&&window.webkit.messageHandlers.kklogin){
      if(logout) window.webkit.messageHandlers.kklogin.postMessage({logout:true});
      else if(ME.name) window.webkit.messageHandlers.kklogin.postMessage({name:ME.name,pin:''});
    }
  }catch(e){}
}
function setLoginOpen(open){
  var modal=document.getElementById('loginModal');
  if(!modal)return;
  try{
    if(open){
      modal.isOpen=true;
      if(typeof modal.present==='function') modal.present();
    }else{
      modal.isOpen=false;
      if(typeof modal.dismiss==='function') modal.dismiss();
    }
  }catch(e){
    modal.isOpen=!!open;
  }
}
function completeLogin(name){
  name=(name||'').trim();
  if(!name)return;
  ME={name:name,pin:''};
  persistName(name);
  setLoginOpen(false);
  syncNativeLogin(false);
  renderAll();
}
function setLoginStep(step){
  var land=document.getElementById('loginLanding');
  var pick=document.getElementById('loginPick');
  if(land)land.classList.toggle('show',step==='landing');
  if(pick)pick.classList.toggle('show',step==='pick');
}
function showLanding(){
  setLoginStep('landing');
  setLoginOpen(true);
  var next=document.getElementById('btnLoginNext');
  if(next)next.onclick=function(){showLoginPick();};
}
function showLoginPick(){
  var members=(S.settings.members||[]).filter(function(m){return m&&m.trim();});
  var el=document.getElementById('loginNames');
  if(!el)return;
  el.innerHTML=members.map(function(m){
    return '<button type="button" class="login-chip" style="color:'+memberColor(m)+';border-color:'+memberColor(m)+'">'+esc(m)+'</button>';
  }).join('')||'<p class="muted">Üye listesi yok</p>';
  el.querySelectorAll('.login-chip').forEach(function(b){
    b.onclick=function(){completeLogin(b.textContent);};
  });
  setLoginStep('pick');
  setLoginOpen(true);
}
function tryAutoLogin(){
  restoreSession();
  if(ME.name){
    setLoginOpen(false);
    renderAll();
    syncNativeLogin(false);
    return;
  }
  readNameFromIdb().then(function(n){
    if(n){
      ME={name:n,pin:''};
      persistName(n);
      setLoginOpen(false);
      renderAll();
      syncNativeLogin(false);
      return;
    }
    showLanding();
  });
}
function showLogin(){
  restoreSession();
  if(ME.name){setLoginOpen(false);return;}
  showLanding();
}
document.getElementById('btnLogout').onclick=function(){
  clearPersistedName();
  ME={name:'',pin:''};
  syncNativeLogin(true);
  renderHeader();
  showLanding();
};

/* =================== [MODULE: proposals.js] =================== */
"use strict";
/* ============ ÖNERİLER ============ */
/* Oran sınıfı: 1.35–1.59 banko (1.35 altı önerilemez), 1.60–2.25 plase, 2.26+ sürpriz */
function numOdd(odd){
  if(typeof odd==='number'&&isFinite(odd))return odd;
  var n=parseFloat(String(odd==null?'':odd).replace(',','.'));
  return isFinite(n)?n:0;
}
function oddClass(odd){
  odd=numOdd(odd)||1;
  if(odd<1.60)return {k:'banko',t:'Banko'};
  if(odd<=2.25)return {k:'plase',t:'Plase'};
  return {k:'surpriz',t:'Sürpriz'};
}
function comparePropsByOdd(a,b){
  var oa=numOdd(proposalBaseOdd(a)),ob=numOdd(proposalBaseOdd(b));
  if(oa!==ob)return oa-ob;
  var da=proposalWhenDate(a),db=proposalWhenDate(b);
  if(da&&db&&da.getTime()!==db.getTime())return da-db;
  return (b.createdAt||0)-(a.createdAt||0);
}
function proposalKickoffPassed(p){
  return !!(p.ko && Number(p.ko)*1000 <= Date.now());
}
function isAiBotProposal(p){
  var by=String((p&& (p.by||p.by_name))||'');
  return /clasura\s*ai/i.test(by) || by.indexOf('🤖')>=0;
}
function getProposalComments(p){
  if(!p||!p.comment)return [];
  var raw=p.comment;
  if(Array.isArray(raw))return raw;
  if(typeof raw==='string'){
    var s=raw.trim();
    if(s.charCodeAt(0)===91&&s.charCodeAt(s.length-1)===93){
      try{
        var arr=JSON.parse(s);
        if(Array.isArray(arr))return arr;
      }catch(e){}
    }
    if(s){
      return [{
        id:'c_init_'+(p.id||'0'),
        by:p.by||'Öneren',
        text:s,
        at:p.createdAt||Date.now()
      }];
    }
  }
  return [];
}
if(typeof window!=='undefined'){ window.getProposalComments = getProposalComments; }
/* Agent yorumu: önce canlı Supabase agent_comments tablosu, yoksa agent-onerileri/kasa.json (grup.yorumlar). */
function agentGrupYorum(p){
  if(!p||!p.id)return null;
  var liveMap=(typeof APP!=='undefined'&&APP&&APP.agentComments)||
    (typeof S!=='undefined'&&S&&S.agentComments)||null;
  var live=liveMap&&liveMap[p.id];
  if(live){
    if(live.status==='ready'&&(live.mac_yorumu||live.bahis_yorumu))return live;
    if(live.status==='pending'){
      var startedAt=live.yazildi?new Date(live.yazildi).getTime():Date.now();
      if(Date.now()-startedAt<150000)return live;
    }
  }
  var d=(typeof AGENT_REPORT_DATA!=='undefined'&&AGENT_REPORT_DATA&&AGENT_REPORT_DATA.grup&&AGENT_REPORT_DATA.grup.yorumlar)||null;
  return (d&&d[p.id])||null;
}
function agentGrupYorumHtml(p){
  var y=agentGrupYorum(p);
  if(!y)return '';
  if(y.status==='pending'){
    return '<div class="prop-agent-box pending">'+
      '<div class="pab-head"><span class="pab-who">🤖 Agent</span><span class="pab-time">Araştırıyor…</span></div>'+
      '<p class="pab-loading">Maç haberleri, eksikler ve ortalamalar taranıyor…</p>'+
    '</div>';
  }
  if(!y.mac_yorumu&&!y.bahis_yorumu)return '';
  var ET={'önerirdi':['Agent de önerirdi','iyi'],'çekinceli':['Agent çekinceli','orta'],'önermezdi':['Agent önermezdi','kotu']};
  var et=ET[y.etiket]||null;
  var saat='';
  if(y.yazildi){
    var ys=String(y.yazildi);
    if(/Z$|[+-]00:00$/i.test(ys)){
      var yd=new Date(ys);
      saat=isNaN(yd.getTime())?ys.slice(11,16):yd.toLocaleTimeString('tr-TR',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'});
    }else{
      saat=ys.slice(11,16);
    }
  }
  return '<div class="prop-agent-box">'+
    '<div class="pab-head"><span class="pab-who">🤖 Agent</span>'+
      (et?'<span class="pab-tag '+et[1]+'">'+esc(et[0])+'</span>':'')+
      (saat?'<span class="pab-time">'+esc(saat)+(y.oran?' · @'+fmtOdd(y.oran):'')+'</span>':'')+
    '</div>'+
    (y.mac_yorumu?'<p><b>Maç:</b> '+esc(y.mac_yorumu)+'</p>':'')+
    (y.bahis_yorumu?'<p><b>Bahis:</b> '+esc(y.bahis_yorumu)+'</p>':'')+
  '</div>';
}
var propDayFilter='all';
var propBFilter=false;
function proposalWhenDate(p){
  if(p.ko) return new Date(Number(p.ko)*1000);
  if(p.date){
    var parts=String(p.date).split('-');
    if(parts.length===3) return new Date(Number(parts[0]),Number(parts[1])-1,Number(parts[2]),12,0,0);
  }
  return null;
}
function isWithinNext5Days(d){
  if(!d) return false;
  var now=new Date();
  var start=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  var end=start.getTime()+7*864e5;
  var t=d.getTime();
  return t>=start.getTime()&&t<end;
}
function propDayBucket(d){
  var dow=d.getDay();
  if(dow===1) return 'mon';
  if(dow===2||dow===3) return 'tuewed';
  if(dow===4) return 'thu';
  if(dow===5) return 'fri';
  if(dow===6) return 'sat';
  if(dow===0) return 'sun';
  return null;
}
function matchesPropDayFilter(p){
  if(p.cls==='uzun') return true;
  var d=proposalWhenDate(p);
  if(!d) return propDayFilter==='all';
  if(!isWithinNext5Days(d)) return false;
  if(propDayFilter==='all') return true;
  return propDayBucket(d)===propDayFilter;
}
function renderProps(){
  var el=document.getElementById('propList');
  var showVotes=(typeof areProposalVotesVisible==='function')?areProposalVotesVisible():true;
  var bBtn=document.getElementById('propBFilter');
  if(bBtn){
    if(!showVotes){
      bBtn.style.display='none';
      if(propBFilter){
        propBFilter=false;
        bBtn.classList.remove('on');
        bBtn.setAttribute('aria-pressed','false');
      }
    } else {
      bBtn.style.display='';
    }
  }
  var lockNotice=document.getElementById('propsLockNotice');
  if(lockNotice){
    lockNotice.style.display=showVotes?'none':'flex';
  }
  // Geçmiş öneriler DB'de kalır; Öneriler listesinde yalnızca başlamamışlar gösterilir.
  var list=(S.proposals||[]).filter(function(p){
    if(proposalKickoffPassed(p)||!matchesPropDayFilter(p))return false;
    if(propBFilter&&showVotes&&(p.votes||[]).length<5)return false;
    return true;
  });
  list.sort(comparePropsByOdd);
  if(!list.length){
    var hasAny=(S.proposals||[]).some(function(p){return !proposalKickoffPassed(p);});
    var msg=propBFilter?'5+ oy alan öneri yok':(hasAny?'Bu gün için öneri yok':'Henüz öneri yok');
    el.innerHTML='<div class="empty-state"><ion-icon name="chatbubbles-outline"></ion-icon><p>'+msg+'</p>'+
      (hasAny||propBFilter?'':'<button type="button" class="btn primary" id="goBuild">Öneri yap</button>')+'</div>';
    var gb=document.getElementById('goBuild');if(gb)gb.onclick=function(){switchTab('build');};
    return;
  }
  var groups={banko:[],plase:[],surpriz:[],uzun:[]};
  list.forEach(function(p){
    var cat = proposalCategory(p).k;
    if(!groups[cat]) groups[cat] = [];
    groups[cat].push(p);
  });
  groups.banko.sort(comparePropsByOdd);
  groups.plase.sort(comparePropsByOdd);
  groups.surpriz.sort(comparePropsByOdd);
  groups.uzun.sort(comparePropsByOdd);
  var propHtml=function(p){
    var votes=p.votes||[];var mine=votes.indexOf(ME.name)>=0;
    var downs=p.downs||[];var mineDown=downs.indexOf(ME.name)>=0;
    var badge=propBadgesHtml(p);
    var started=p.ko&&p.ko*1000<=Date.now();
    var oc=proposalCategory(p);
    var when=p.ko?new Date(p.ko*1000).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
    var cmts=getProposalComments(p);
    var cmtCount=cmts.length;
    var hasCmt=cmtCount>0;
    var latestCmt=hasCmt?cmts[cmts.length-1]:null;
    var cmtPreview=latestCmt?(latestCmt.by?('<b>'+esc(latestCmt.by)+':</b> '):'')+esc(latestCmt.text):'';
    var moreCmtBadge=cmtCount>1?('<span class="cmt-more-pill">+'+(cmtCount-1)+'</span>'):'';
    var curOdd = numOdd(p.odd) || 1;
    var initOdd = proposalBaseOdd(p);
    
    var oddDiff = Math.round((curOdd - initOdd) * 100) / 100;
    var oddDiffHtml = '';
    if (Math.abs(oddDiff) >= 0.01) {
      if (curOdd > initOdd) {
        oddDiffHtml = '<div class="prop-odd-diff up" title="İlk eklenen oran: @' + fmtOdd(initOdd) + ' → Güncel oran: @' + fmtOdd(curOdd) + ' (+' + fmtOdd(oddDiff) + ')">' +
          '<span class="odd-diff-label">İlk:</span><span class="odd-diff-num">@' + fmtOdd(initOdd) + '</span><span class="odd-diff-icon">↗</span>' +
        '</div>';
      } else {
        oddDiffHtml = '<div class="prop-odd-diff down" title="İlk eklenen oran: @' + fmtOdd(initOdd) + ' → Güncel oran: @' + fmtOdd(curOdd) + ' (' + fmtOdd(oddDiff) + ')">' +
          '<span class="odd-diff-label">İlk:</span><span class="odd-diff-num">@' + fmtOdd(initOdd) + '</span><span class="odd-diff-icon">↘</span>' +
        '</div>';
      }
    } else {
      oddDiffHtml = '<div class="prop-odd-diff same" title="İlk eklenen oran: @' + fmtOdd(initOdd) + ' (oran değişmedi)">' +
        '<span class="odd-diff-label">İlk:</span><span class="odd-diff-num">@' + fmtOdd(initOdd) + '</span>' +
      '</div>';
    }

    var b=basket();
    var inBasket=b.some(function(x){return String(x.propId)===String(p.id)||(x.match===p.match&&x.pick===p.pick);});
    var cartBtnClass='btn tiny'+(inBasket?' in-basket':'');
    var cartIcon=inBasket?'cart':'cart-outline';

    return '<div class="prop" data-id="'+p.id+'">'+
      '<div class="prop-top">'+
        '<div class="prop-title"><b>'+esc(p.match)+'</b>'+(badge?'<div class="prop-badges">'+badge+'</div>':'')+
          '<div class="prop-meta">'+esc(p.market)+': <b>'+esc(p.pick)+'</b>'+(when?' · '+when:'')+' · '+[p.by].concat(p.also||[]).map(nameSpan).join(', ')+'</div>'+
          (hasCmt?'<div class="prop-comment-box" data-act="comment" title="Yorumları Gör / Yanıtla"><span class="cmt-icon">💬</span><span class="cmt-txt">'+cmtPreview+'</span>'+moreCmtBadge+'</div>':'')+
        '</div>'+
        '<div class="prop-odd"><span class="podd" title="Güncel Oran">@'+fmtOdd(curOdd)+'</span>'+oddDiffHtml+'<span class="pill '+oc.k+' prop-odd-pill">'+oc.t+'</span></div>'+
      '</div>'+
      '<div class="prop-foot">'+
        '<div class="prop-votes">'+
          voteBtnHtml('up',votes.length,mine,started)+
          voteBtnHtml('down',downs.length,mineDown,started)+
        '</div>'+
        '<div class="prop-btns">'+
          '<button class="btn tiny icon-only'+(hasCmt?' has-comment':'')+'" data-act="comment" title="'+(hasCmt?cmtCount+' yorum · Yanıtla':'Yorum ekle')+'">'+
            '<ion-icon name="'+(hasCmt?'chatbubble':'chatbubble-outline')+'"></ion-icon>'+
            (hasCmt?'<span class="cmt-count-bubble">'+cmtCount+'</span>':'')+
          '</button>'+
          '<button class="'+cartBtnClass+'" data-act="tocoupon"'+(started?' disabled':'')+' title="'+(inBasket?'Sepetten çıkar':'Sepete ekle')+'"><ion-icon name="'+cartIcon+'"></ion-icon>'+(inBasket?'<span class="in-basket-dot"></span>':'')+' </button>'+
          (p.eventId?'<button class="btn tiny icon-only" data-act="frommatch"'+(started?' disabled':'')+' title="Maçtan"><ion-icon name="flash-outline"></ion-icon></button>':'')+
          '<button class="btn tiny danger icon-only" data-act="del" title="Sil"><ion-icon name="trash-outline"></ion-icon></button>'+
        '</div>'+
      '</div>'+
      '<div class="vote-roster">'+voteRosterHtml(votes,downs)+'</div>'+
      agentGrupYorumHtml(p)+
      '</div>';
  };
  var GRP=[['banko','Banko','1.35–1.59'],['plase','Plase','1.60–2.25'],['surpriz','Sürpriz','2.26+'],['uzun','Uzun vadeli','özel']];
  var mainKeys=['banko','plase','surpriz'];
  var html='', mainCount=0;
  mainKeys.forEach(function(k){
    if(!groups[k].length)return;
    if(mainCount)html+='<div class="grp-sep" aria-hidden="true"></div>';
    var g=GRP.filter(function(x){return x[0]===k;})[0];
    html+='<div class="grp-title type-main '+g[0]+'"><strong>'+g[1]+'</strong><span>'+g[2]+'</span></div>'+groups[k].map(propHtml).join('');
    mainCount++;
  });
  if(groups.uzun.length){
    if(mainCount)html+='<div class="grp-sep" aria-hidden="true"></div>';
    var ug=GRP[3];
    html+='<div class="grp-title '+ug[0]+'"><strong>'+ug[1]+'</strong><span>'+ug[2]+'</span></div>'+groups.uzun.map(propHtml).join('');
  }
  el.innerHTML=html;
  el.querySelectorAll('.prop').forEach(function(box){
    var propId=box.dataset.id;
    var p=(S.proposals||[]).find(function(x){return String(x.id)===String(propId);});
    if(!p)return;
    var upBtn=box.querySelector('.votebtn.up');
    if(upBtn)upBtn.onclick=function(ev){ev.preventDefault();if(this.disabled)return;voteMutate('toggleVote',{id:p.id,name:ME.name});};
    var downBtn=box.querySelector('.votebtn.down');
    if(downBtn)downBtn.onclick=function(ev){ev.preventDefault();if(this.disabled)return;voteMutate('toggleDown',{id:p.id,name:ME.name});};
    box.querySelectorAll('[data-act=comment]').forEach(function(cmtEl){
      cmtEl.onclick=function(ev){
        if(ev){ev.preventDefault();ev.stopPropagation();}
        openProposalComment(p);
      };
    });
    var toCouponBtn=box.querySelector('[data-act=tocoupon]');
    if(toCouponBtn){
      toCouponBtn.onclick=function(ev){
        if(ev){ev.preventDefault();ev.stopPropagation();}
        try{
          if(p.ko&&Number(p.ko)*1000<=Date.now()){toast('Maç başlamış — kupona eklenemez');return;}
          var b=basket();
          var existingIdx=-1;
          if(p.id){
            existingIdx=b.findIndex(function(x){return String(x.propId)===String(p.id);});
          }
          if(existingIdx<0){
            existingIdx=b.findIndex(function(x){return x.match===p.match&&x.pick===p.pick;});
          }
          if(existingIdx>=0){
            // Zaten sepette — ikinci kasıtlı tıklamada çıkar, ilkinde uyar
            if(!toCouponBtn.dataset.confirmRemove){
              toCouponBtn.dataset.confirmRemove='1';
              toCouponBtn.style.outline='2px solid #ff5555';
              toast('Zaten sepette · Kaldırmak için tekrar dokun');
              setTimeout(function(){if(toCouponBtn){toCouponBtn.dataset.confirmRemove='';toCouponBtn.style.outline='';}},3000);
              return;
            }
            toCouponBtn.dataset.confirmRemove='';
            toCouponBtn.style.outline='';
            b.splice(existingIdx,1);
            saveBasket();
            // Butonu güncelle (sepetten çıkıldı)
            toCouponBtn.className='btn tiny';
            toCouponBtn.innerHTML='<ion-icon name="cart-outline"></ion-icon> ';
            toCouponBtn.title='Sepete ekle';
            try{renderBasket();}catch(e){}
            toast('Sepetten çıkarıldı');
            return;
          }
          b.push({
            id: uid(),
            propId: p.id || ('p_' + uid()),
            eventId: p.eventId || p.event_id || null,
            mktI: p.mktI || p.mkt_i || null,
            no: p.no || null,
            match: p.match,
            league: p.league || '',
            ko: p.ko || null,
            cls: p.cls || null,
            market: p.market,
            pick: p.pick,
            odd: Number(p.odd) || 1.80,
            by: p.by || p.by_name || (ME && ME.name) || 'Üye',
            also: (p.also || []).slice(),
            result: 'open'
          });
          var k=proposalCategory(p).k;
          var bTypeEl=document.getElementById('bType');
          if(bTypeEl) bTypeEl.value=k;
          saveBasket();
          // Butonu anında güncelle (sepete eklendi görsel geri bildirimi)
          toCouponBtn.className='btn tiny in-basket';
          toCouponBtn.innerHTML='<ion-icon name="cart"></ion-icon><span class="in-basket-dot"></span> ';
          toCouponBtn.title='Sepetten çıkar';
          console.log('[CLASURA] Sepete eklendi. APP.basket.length=',APP.basket.length,'localStorage=',Store.get('kk-basket',[]).length);
          try{renderBasket();}catch(e){console.error('[CLASURA] renderBasket err:',e);}
          var label=(TYPE_TR&&TYPE_TR[k])?TYPE_TR[k]:'Kupon';
          toast('Sepete eklendi · '+label+' ('+APP.basket.length+')');
        }catch(err){
          console.error('[CLASURA] tocoupon err:',err,err&&err.stack);
          toast('Hata: '+String(err&&err.message||err));
        }
      };
    }
    var delBtn=box.querySelector('[data-act=del]');
    if(delBtn)delBtn.onclick=function(){
      if(p.by!==ME.name && !isAiBotProposal(p)){
        toast('Sadece öneren kişi silebilir'+(p.by?' ('+p.by+')':''));
        return;
      }
      if(!confirm('Öneriyi silmek istediğine emin misin?'))return;
      mutate('delProposal',{id:p.id});
    };
    var fm=box.querySelector('[data-act=frommatch]');
    if(fm)fm.onclick=function(){openDetail(p.eventId,true);};
  });
}

var _lastVotesVisibleState = null;
setInterval(function(){
  if(typeof areProposalVotesVisible !== 'function') return;
  var cur = areProposalVotesVisible();
  if(_lastVotesVisibleState !== null && _lastVotesVisibleState !== cur){
    _lastVotesVisibleState = cur;
    try { renderProps(); } catch(e){}
  } else {
    _lastVotesVisibleState = cur;
  }
}, 30000);

/* =================== [MODULE: schedule.js] =================== */
"use strict";
/* ============ MAÇ PROGRAMI ============ */
var EV=[],COMPS={},dayFilter='today',leagueFilter=null,searchQ='';
var WC_CI=202607;
/* ============ ÖNERİ YAP — TÜM AVRUPA LİGLERİ & CONFIG SİSTEMİ ============ */
var LEAGUE_ALLOW=[
  // 🇹🇷 TÜRKİYE
  { id:'tr-super', label:'Türkiye Süper Ligi', country:'🇹🇷 Türkiye', tier:'⭐ 1. Seviye Lig', desc:'Türkiye en üst futbol ligi (19 takım)', def:true,
    test:function(n){ return /(türkiye|trendyol).*süper\s*lig/i.test(n) && !/1\.\s*lig|kupa|kadın|women|bayan|u1[89]|u2[01]/i.test(n); } },
  { id:'tr-1lig', label:'Trendyol 1. Lig', country:'🇹🇷 Türkiye', tier:'⚽ 2. Seviye Lig', desc:'Türkiye 2. kademe profesyonel ligi', def:true,
    test:function(n){ return /(türkiye|tff|trendyol|ptt).*(1\.\s*lig|birinci\s*lig)|^1\.\s*lig$/i.test(n) && !/kadın|women|frauen|bayan|u1[89]|u2[01]|kupa|cup/i.test(n); } },
  { id:'tr-kupa', label:'Ziraat Türkiye Kupası', country:'🇹🇷 Türkiye', tier:'🏆 Ulusal Kupa', desc:'Türkiye ulusal eleme kupası maçları', def:true,
    test:function(n){ return /(türkiye.*kupa|ziraat.*kupa|turkish\s*cup|turkey\s*cup)/i.test(n) && !/kadın|women|frauen|bayan|u1[89]|u2[01]|u23/i.test(n); } },

  // 🇬🇧 İNGİLTERE
  { id:'en-premier', label:'İngiltere Premier Lig', country:'🇬🇧 İngiltere', tier:'⭐ 1. Seviye Lig', desc:'İngiltere en üst ligi (20 takım)', def:true,
    test:function(n){ return /(ingiltere|İngiltere|england).*(premier\s*lig|premier\s*league)/i.test(n) && !/kadın|women|bayan|reserve|youth|u1[89]|u2[01]|u23|kupa|cup/i.test(n); } },
  { id:'en-championship', label:'İngiltere Championship', country:'🇬🇧 İngiltere', tier:'⚽ 2. Seviye Lig', desc:'İngiltere 2. kademe ligi (24 takım)', def:false,
    test:function(n){ return /(ingiltere|İngiltere|england|efl).*(championship)/i.test(n) && !/kadın|women|u1[89]|u2[01]|u23/i.test(n); } },
  { id:'en-facup', label:'İngiltere FA Cup', country:'🇬🇧 İngiltere', tier:'🏆 Ulusal Kupa', desc:'Dünyanın en eski futbol federasyon kupası', def:false,
    test:function(n){ return /(ingiltere|İngiltere|england).*(fa\s*cup|fa\s*kupa)|^fa\s*cup$/i.test(n) && !/kadın|women|u1[89]|u2[01]|youth/i.test(n); } },
  { id:'en-eflcup', label:'İngiltere EFL / Lig Kupası', country:'🇬🇧 İngiltere', tier:'👑 Lig Kupası', desc:'Carabao Cup lig kupası eleme maçları', def:false,
    test:function(n){ return /(ingiltere|İngiltere|england).*(efl\s*cup|lig\s*kupa|carabao)|carabao\s*cup/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'en-leagueone', label:'İngiltere League One', country:'🇬🇧 İngiltere', tier:'🥉 3. Seviye Lig', desc:'İngiltere 3. kademe profesyonel ligi', def:false,
    test:function(n){ return /(ingiltere|İngiltere|england).*(league\s*one|1\.\s*lig)/i.test(n) && !/premier|championship|kadın|women/i.test(n); } },

  // 🇪🇸 İSPANYA
  { id:'es-laliga', label:'İspanya La Liga', country:'🇪🇸 İspanya', tier:'⭐ 1. Seviye Lig', desc:'İspanya en üst futbol ligi (Primera División)', def:true,
    test:function(n){ return /(ispanya|İspanya).*la\s*liga|(^|\s)la\s*liga(\s|$)|laliga/i.test(n) && !/2|smartbank|hypermotion|kadın|women|frauen|bayan|kupa|copa/i.test(n); } },
  { id:'es-segunda', label:'İspanya La Liga 2 (Segunda)', country:'🇪🇸 İspanya', tier:'⚽ 2. Seviye Lig', desc:'İspanya 2. kademe ligi (Hypermotion)', def:false,
    test:function(n){ return /(ispanya|İspanya).*(segunda|la\s*liga\s*2|hypermotion|smartbank)/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'es-copa', label:'İspanya Kral Kupası (Copa del Rey)', country:'🇪🇸 İspanya', tier:'🏆 Ulusal Kupa', desc:'Copa del Rey İspanya eleme kupası', def:false,
    test:function(n){ return /(ispanya|İspanya).*(kral\s*kupa|copa\s*del\s*rey)|copa\s*del\s*rey/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇩🇪 ALMANYA
  { id:'de-bundesliga', label:'Almanya Bundesliga', country:'🇩🇪 Almanya', tier:'⭐ 1. Seviye Lig', desc:'Almanya en üst futbol ligi (18 takım)', def:true,
    test:function(n){ return /(almanya|germany|deutschland).*(bundesliga|1\.\s*lig)|^bundesliga$/i.test(n) && !/avusturya|austria|2\.|3\.|kadın|women|frauen|bayan|amatör|amateur|kupa|pokal/i.test(n); } },
  { id:'de-2bundesliga', label:'Almanya 2. Bundesliga', country:'🇩🇪 Almanya', tier:'⚽ 2. Seviye Lig', desc:'Almanya 2. kademe profesyonel ligi', def:false,
    test:function(n){ return /(almanya|germany|deutschland).*(2\.\s*bundesliga)|^2\.\s*bundesliga$/i.test(n) && !/kadın|women|frauen/i.test(n); } },
  { id:'de-dfbpokal', label:'Almanya DFB-Pokal (Kupa)', country:'🇩🇪 Almanya', tier:'🏆 Ulusal Kupa', desc:'Almanya Federasyon Kupası eleme maçları', def:false,
    test:function(n){ return /(almanya|germany|deutschland).*(dfb|dfb\s*pokal|almanya\s*kupa)|dfb\s*pokal/i.test(n) && !/kadın|women|frauen/i.test(n); } },

  // 🇮🇹 İTALYA
  { id:'it-seriea', label:'İtalya Serie A', country:'🇮🇹 İtalya', tier:'⭐ 1. Seviye Lig', desc:'İtalya en üst futbol ligi (20 takım)', def:true,
    test:function(n){ return /(italya|İtalya).*serie\s*a|(^|\s)serie\s*a(\s|$)/i.test(n) && !/brezilya|serie\s*b|kadın|women|frauen|bayan|coppa|kupa/i.test(n); } },
  { id:'it-serieb', label:'İtalya Serie B', country:'🇮🇹 İtalya', tier:'⚽ 2. Seviye Lig', desc:'İtalya 2. kademe profesyonel ligi', def:false,
    test:function(n){ return /(italya|İtalya).*serie\s*b|(^|\s)serie\s*b(\s|$)/i.test(n) && !/brezilya|kadın|women/i.test(n); } },
  { id:'it-coppa', label:'İtalya Kupası (Coppa Italia)', country:'🇮🇹 İtalya', tier:'🏆 Ulusal Kupa', desc:'Coppa Italia ulusal eleme kupası', def:false,
    test:function(n){ return /(italya|İtalya).*(coppa\s*italia|italya\s*kupa)|coppa\s*italia/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇫🇷 FRANSA
  { id:'fr-ligue1', label:'Fransa Ligue 1', country:'🇫🇷 Fransa', tier:'⭐ 1. Seviye Lig', desc:'Fransa en üst futbol ligi (18 takım)', def:true,
    test:function(n){ return /(fransa|france).*(ligue\s*1|1\.\s*lig)|^ligue\s*1$/i.test(n) && !/ligue\s*2|kadın|women|frauen|bayan|coupe|kupa/i.test(n); } },
  { id:'fr-ligue2', label:'Fransa Ligue 2', country:'🇫🇷 Fransa', tier:'⚽ 2. Seviye Lig', desc:'Fransa 2. kademe profesyonel ligi', def:false,
    test:function(n){ return /(fransa|france).*(ligue\s*2)|^ligue\s*2$/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'fr-coupe', label:'Fransa Kupası (Coupe de France)', country:'🇫🇷 Fransa', tier:'🏆 Ulusal Kupa', desc:'Coupe de France ulusal eleme kupası', def:false,
    test:function(n){ return /(fransa|france).*(coupe\s*de\s*france|fransa\s*kupa)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇳🇱 HOLLANDA
  { id:'nl-eredivisie', label:'Hollanda Eredivisie', country:'🇳🇱 Hollanda', tier:'⭐ 1. Seviye Lig', desc:'Hollanda en üst futbol ligi (18 takım)', def:true,
    test:function(n){ return /(hollanda|netherlands).*eredivisie|(^|\s)eredivisie(\s|$)/i.test(n) && !/kadın|women|frauen|bayan|eerste|jong|beker|kupa/i.test(n); } },
  { id:'nl-eerstedivisie', label:'Hollanda Eerste Divisie', country:'🇳🇱 Hollanda', tier:'⚽ 2. Seviye Lig', desc:'Hollanda 2. kademe profesyonel ligi', def:false,
    test:function(n){ return /(hollanda|netherlands).*(eerste\s*divisie|2\.\s*lig)|eerste\s*divisie/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'nl-beker', label:'Hollanda KNVB Beker (Kupa)', country:'🇳🇱 Hollanda', tier:'🏆 Ulusal Kupa', desc:'KNVB Beker Hollanda kupa maçları', def:false,
    test:function(n){ return /(hollanda|netherlands).*(knvb|beker|hollanda\s*kupa)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇵🇹 PORTEKİZ
  { id:'pt-primeira', label:'Portekiz Primeira Liga', country:'🇵🇹 Portekiz', tier:'⭐ 1. Seviye Lig', desc:'Portekiz en üst futbol ligi (18 takım)', def:true,
    test:function(n){ return /(portekiz|portugal).*(primeira|premier\s*lig|1\.\s*lig)|^primeira\s*liga$/i.test(n) && !/segunda|2\.\s*lig|kadın|women|taça|taca|kupa/i.test(n); } },
  { id:'pt-segunda', label:'Portekiz Segunda Liga', country:'🇵🇹 Portekiz', tier:'⚽ 2. Seviye Lig', desc:'Portekiz 2. kademe profesyonel ligi', def:false,
    test:function(n){ return /(portekiz|portugal).*(segunda|2\.\s*lig)|^segunda\s*liga$/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'pt-taca', label:'Portekiz Kupası (Taça de Portugal)', country:'🇵🇹 Portekiz', tier:'🏆 Ulusal Kupa', desc:'Taça de Portugal ulusal kupa maçları', def:false,
    test:function(n){ return /(portekiz|portugal).*(taça|taca|portekiz\s*kupa)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇧🇪 BELÇİKA
  { id:'be-pro', label:'Belçika Pro Lig', country:'🇧🇪 Belçika', tier:'⭐ 1. Seviye Lig', desc:'Jupiler Pro League en üst Belçika ligi', def:true,
    test:function(n){ return /(belçika|belgium).*(pro\s*lig|jupiler)|^pro\s*league$/i.test(n) && !/2\.\s*lig|challenger|kadın|women|kupa|cup/i.test(n); } },
  { id:'be-cup', label:'Belçika Kupası (Croky Cup)', country:'🇧🇪 Belçika', tier:'🏆 Ulusal Kupa', desc:'Croky Cup Belçika ulusal eleme kupası', def:false,
    test:function(n){ return /(belçika|belgium).*(kupa|cup|croky)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🏴󠁧󠁢󠁳󠁣󠁴󠁿 İSKOÇYA
  { id:'sco-premiership', label:'İskoçya Premiership', country:'🏴󠁧󠁢󠁳󠁣󠁴󠁿 İskoçya', tier:'⭐ 1. Seviye Lig', desc:'İskoçya en üst ligi (Celtic, Rangers vb.)', def:false,
    test:function(n){ return /(iskoç|İskoç|scotland).*(premiership|premier\s*lig|1\.\s*lig)/i.test(n) && !/championship|league\s*one|kadın|women|kupa|cup/i.test(n); } },
  { id:'sco-cup', label:'İskoçya Kupası (Scottish Cup)', country:'🏴󠁧󠁢󠁳󠁣󠁴󠁿 İskoçya', tier:'🏆 Ulusal Kupa', desc:'Scottish Cup İskoçya ulusal kupası', def:false,
    test:function(n){ return /(iskoç|İskoç|scotland).*(kupa|cup)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇩🇰 DANİMARKA
  { id:'dk-superliga', label:'Danimarka Süper Ligi', country:'🇩🇰 Danimarka', tier:'⭐ 1. Seviye Lig', desc:'Danimarka Superligaen en üst ligi', def:true,
    test:function(n){ return /(danimarka|denmark).*(süper\s*lig|superliga|1\.\s*lig)|^superliga$/i.test(n) && !/2\.\s*lig|kadın|women|kupa|cup/i.test(n); } },
  { id:'dk-cup', label:'Danimarka Kupası (DBU Pokalen)', country:'🇩🇰 Danimarka', tier:'🏆 Ulusal Kupa', desc:'DBU Pokalen Danimarka eleme kupası', def:false,
    test:function(n){ return /(danimarka|denmark).*(kupa|cup|pokal)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇨🇭 İSVİÇRE
  { id:'ch-super', label:'İsviçre Süper Ligi', country:'🇨🇭 İsviçre', tier:'⭐ 1. Seviye Lig', desc:'İsviçre Super League en üst ligi', def:true,
    test:function(n){ return /(isviçre|İsviçre|swiss|switzerland).*(süper\s*lig|super\s*league|1\.\s*lig)/i.test(n) && !/challenge|yükselme|promotion|2\.\s*lig|3\.\s*lig|kadın|women|kupa|cup/i.test(n); } },
  { id:'ch-cup', label:'İsviçre Kupası', country:'🇨🇭 İsviçre', tier:'🏆 Ulusal Kupa', desc:'Schweizer Cup İsviçre eleme kupası', def:false,
    test:function(n){ return /(isviçre|İsviçre|swiss|switzerland).*(kupa|cup|schweizer\s*cup)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇦🇹 AVUSTURYA
  { id:'at-bundesliga', label:'Avusturya Bundesliga', country:'🇦🇹 Avusturya', tier:'⭐ 1. Seviye Lig', desc:'Avusturya en üst kademe futbol ligi', def:false,
    test:function(n){ return /(avusturya|austria|österreich).*(bundesliga|1\.\s*lig)/i.test(n) && !/2\.\s*liga|kadın|women|kupa|cup/i.test(n); } },
  { id:'at-cup', label:'Avusturya Kupası (ÖFB Cup)', country:'🇦🇹 Avusturya', tier:'🏆 Ulusal Kupa', desc:'ÖFB-Cup Avusturya ulusal kupa maçları', def:false,
    test:function(n){ return /(avusturya|austria|österreich).*(öfb|kupa|cup)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇬🇷 YUNANİSTAN
  { id:'gr-super', label:'Yunanistan Süper Ligi', country:'🇬🇷 Yunanistan', tier:'⭐ 1. Seviye Lig', desc:'Yunanistan Super League 1 en üst ligi', def:false,
    test:function(n){ return /(yunanistan|greece).*(süper\s*lig|super\s*league|1\.\s*lig)/i.test(n) && !/2\.\s*lig|kadın|women|kupa|cup/i.test(n); } },
  { id:'gr-cup', label:'Yunanistan Kupası', country:'🇬🇷 Yunanistan', tier:'🏆 Ulusal Kupa', desc:'Kypello Elladas Yunanistan kupa maçları', def:false,
    test:function(n){ return /(yunanistan|greece).*(kupa|cup)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🌍 DİĞER AVRUPA
  { id:'no-eliteserien', label:'Norveç Eliteserien', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'Norveç en üst futbol ligi', def:false,
    test:function(n){ return /(norveç|norway).*(eliteserien|süper\s*lig|1\.\s*lig)|^eliteserien$/i.test(n) && !/obos|2\.\s*lig|kadın|women/i.test(n); } },
  { id:'se-allsvenskan', label:'İsveç Allsvenskan', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'İsveç en üst futbol ligi', def:false,
    test:function(n){ return /(isveç|İsveç|sweden).*(allsvenskan|1\.\s*lig)|^allsvenskan$/i.test(n) && !/superettan|kadın|women/i.test(n); } },
  { id:'pl-ekstraklasa', label:'Polonya Ekstraklasa', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'Polonya en üst futbol ligi', def:false,
    test:function(n){ return /(polonya|poland).*(ekstraklasa|1\.\s*lig)|^ekstraklasa$/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'cz-first', label:'Çekya 1. Ligi (Chance Liga)', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'Çekya Chance Liga en üst ligi', def:false,
    test:function(n){ return /(çek|çekya|czech).*(1\.\s*lig|chance\s*liga|first\s*league)/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'hr-hnl', label:'Hırvatistan HNL', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'Hırvatistan HNL en üst futbol ligi', def:false,
    test:function(n){ return /(hırvatistan|croatia).*(hnl|1\.\s*lig|prva)/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'ro-liga1', label:'Romanya Liga 1 (SuperLiga)', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'Romanya SuperLiga 1. kademe ligi', def:false,
    test:function(n){ return /(romanya|romania).*(superliga|liga\s*1|1\.\s*lig)/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'rs-super', label:'Sırbistan Süper Ligi', country:'🌍 Diğer Avrupa', tier:'⭐ 1. Seviye Lig', desc:'Sırbistan SuperLiga 1. kademe ligi', def:false,
    test:function(n){ return /(sırbistan|serbia).*(süper\s*lig|super\s*liga)/i.test(n) && !/kadın|women/i.test(n); } },

  // 🇪🇺 UEFA
  { id:'uefa-cl', label:'UEFA Şampiyonlar Ligi', country:'🇪🇺 UEFA', tier:'🌟 Şampiyonlar Ligi', desc:'Avrupa kulüplerinin 1 numaralı kupası', def:true,
    test:function(n){ return /uefa.*şampiyonlar|uefa.*champions/i.test(n) && !/kadın|genç|youth|women|afc|asya/i.test(n); } },
  { id:'uefa-el', label:'UEFA Avrupa Ligi', country:'🇪🇺 UEFA', tier:'🛡️ Avrupa Ligi', desc:'UEFA Avrupa Ligi grup ve eleme maçları', def:true,
    test:function(n){ return /uefa.*avrupa|uefa.*europa/i.test(n) && !/konferans|conference|kadın|women/i.test(n); } },
  { id:'uefa-ecl', label:'UEFA Konferans Ligi', country:'🇪🇺 UEFA', tier:'🎯 Konferans Ligi', desc:'UEFA Konferans Ligi grup ve eleme maçları', def:true,
    test:function(n){ return /uefa.*konferans|uefa.*conference/i.test(n) && !/kadın|women/i.test(n); } },
  { id:'uefa-nl', label:'UEFA Uluslar Ligi', country:'🇪🇺 UEFA', tier:'🌍 Milli Takımlar', desc:'UEFA Uluslar Ligi milli takım maçları', def:true,
    test:function(n){ return /(uefa.*)?(uluslar\s*ligi|nations\s*league)/i.test(n) && !/kadın|women|frauen|bayan|voleybol|basket|u1[89]|u2[01]/i.test(n); } },
  { id:'uefa-super', label:'UEFA Süper Kupa', country:'🇪🇺 UEFA', tier:'🥇 Süper Kupa', desc:'Şampiyonlar Ligi & Avrupa Ligi galipleri finali', def:true,
    test:function(n){ return /uefa.*süper\s*kupa|uefa.*super\s*cup/i.test(n) && !/kadın|women/i.test(n); } }
];

var LEAGUE_STORAGE_KEY='clasura_allowed_leagues';
var _leagueCfgCache = null;

function getLeagueConfig(){
  if(_leagueCfgCache && typeof _leagueCfgCache === 'object' && Object.keys(_leagueCfgCache).length){
    return _leagueCfgCache;
  }
  var raw = null;
  try{ raw = localStorage.getItem(LEAGUE_STORAGE_KEY); }catch(e){}
  if(!raw){ try{ raw = sessionStorage.getItem(LEAGUE_STORAGE_KEY); }catch(e){} }
  if(!raw){
    try{
      var m = document.cookie.match(/(?:^|; )clasura_allowed_leagues=([^;]*)/);
      if(m) raw = decodeURIComponent(m[1]||'');
    }catch(e){}
  }
  if(raw){
    try{
      var cfg = JSON.parse(raw);
      if(cfg && typeof cfg === 'object' && Object.keys(cfg).length){
        _leagueCfgCache = cfg;
        return cfg;
      }
    }catch(e){}
  }
  var defs = {};
  for(var i=0; i<LEAGUE_ALLOW.length; i++){
    defs[LEAGUE_ALLOW[i].id] = !!LEAGUE_ALLOW[i].def;
  }
  _leagueCfgCache = defs;
  return defs;
}

function saveLeagueConfig(cfg){
  if(!cfg || typeof cfg !== 'object') return;
  _leagueCfgCache = cfg;
  var json = JSON.stringify(cfg);
  try{ localStorage.setItem(LEAGUE_STORAGE_KEY, json); }catch(e){}
  try{ sessionStorage.setItem(LEAGUE_STORAGE_KEY, json); }catch(e){}
  try{ document.cookie = 'clasura_allowed_leagues=' + encodeURIComponent(json) + ';path=/;max-age=31536000;SameSite=Lax'; }catch(e){}
  try{
    if(typeof window !== 'undefined' && window.indexedDB){
      var req = indexedDB.open('kk-auth', 1);
      req.onupgradeneeded = function(){ try{ req.result.createObjectStore('kv'); }catch(e){} };
      req.onsuccess = function(){
        try{
          var db = req.result;
          var tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(json, 'clasura_allowed_leagues');
        }catch(e){}
      };
    }
  }catch(e){}
}

function isLeagueActive(idOrLabel){
  if(!idOrLabel)return false;
  var cfg=getLeagueConfig();
  if(typeof cfg[idOrLabel]==='boolean')return cfg[idOrLabel];
  for(var i=0;i<LEAGUE_ALLOW.length;i++){
    if(LEAGUE_ALLOW[i].label===idOrLabel||LEAGUE_ALLOW[i].id===idOrLabel){
      return cfg[LEAGUE_ALLOW[i].id]!=null?!!cfg[LEAGUE_ALLOW[i].id]:!!LEAGUE_ALLOW[i].def;
    }
  }
  return false;
}

function setLeagueActive(id,val){
  var cfg=getLeagueConfig();
  cfg[id]=!!val;
  saveLeagueConfig(cfg);
}

function setAllLeaguesActive(val){
  var cfg={};
  for(var i=0;i<LEAGUE_ALLOW.length;i++){
    cfg[LEAGUE_ALLOW[i].id]=!!val;
  }
  saveLeagueConfig(cfg);
}

function resetLeagueConfigToDefaults(){
  var cfg={};
  for(var i=0;i<LEAGUE_ALLOW.length;i++){
    cfg[LEAGUE_ALLOW[i].id]=!!LEAGUE_ALLOW[i].def;
  }
  saveLeagueConfig(cfg);
  return cfg;
}

function getActiveLeagueIdsString(){
  var cfg=getLeagueConfig();
  var arr=[];
  for(var i=0;i<LEAGUE_ALLOW.length;i++){
    var id=LEAGUE_ALLOW[i].id;
    if(cfg[id]!=null ? !!cfg[id] : !!LEAGUE_ALLOW[i].def){
      arr.push(id);
    }
  }
  return arr.sort().join(',');
}

var LEAGUE_ID_HINTS={
  126:'UEFA Şampiyonlar Ligi',71522:'UEFA Şampiyonlar Ligi',46194:'UEFA Şampiyonlar Ligi',2074:'UEFA Şampiyonlar Ligi',2348:'UEFA Şampiyonlar Ligi',
  588:'UEFA Avrupa Ligi',46195:'UEFA Avrupa Ligi',
  23986:'UEFA Konferans Ligi',76759:'UEFA Konferans Ligi',46196:'UEFA Konferans Ligi',
  1407:'UEFA Uluslar Ligi',
  584:'Türkiye Süper Ligi',1980:'Trendyol 1. Lig',1983:'Ziraat Türkiye Kupası',
  322:'Hollanda Eredivisie',681:'Hollanda 1. Lig',
  566:'Portekiz Primeira Liga',50757:'Portekiz 2. Lig',
  148:'Belçika Pro Lig',2674:'Belçika 2. Lig',
  381:'Fransa Ligue 1',586:'Fransa Ligue 1',60447:'Fransa Ligue 1',614:'Fransa Ligue 2',
  45:'Almanya Bundesliga',347:'Almanya Bundesliga',132:'Almanya 2. Bundesliga',161:'Almanya 3. Lig',130:'Almanya Kupası',
  573:'Norveç Eliteserien',571:'Norveç 1. Lig',1873:'Norveç Eliteserien',
  202:'Polonya Ekstraklasa',997:'Polonya 1. Lig',
  569:'Danimarka Süper Lig',302:'Danimarka 1.Lig',
  628:'Finlandiya Veikkausliiga',
  345:'Çekya 1. Ligi',1258:'Çekya 1. Ligi',51266:'Çekya 1. Ligi',986:'Çekya 2. Lig',
  1912:'Romanya 1. Lig',49356:'Romanya 1. Lig',
  5578:'Sırbistan Süper Ligi',
  58615:'Yunanistan Süper Ligi',5441:'Yunanistan Süper Ligi',
  57705:'İsviçre Süper Ligi',1209:'Avusturya Bundesliga'
};
var DAILY_COMP_IDS={71522:1,76759:1};
function registerDailyComps(compsMap){
  for(var id in compsMap){
    var ci=Number(id), n=String(compsMap[id]||'');
    if(!ci||!/günlük\s*bahis/i.test(n))continue;
    DAILY_COMP_IDS[ci]=1;
    if(/şamp|champ/i.test(n)&&!LEAGUE_ID_HINTS[ci])LEAGUE_ID_HINTS[ci]='UEFA Şampiyonlar Ligi';
    else if(/konferans|conference/i.test(n)&&!LEAGUE_ID_HINTS[ci])LEAGUE_ID_HINTS[ci]='UEFA Konferans Ligi';
    else if(/uluslar|nations/i.test(n)&&!LEAGUE_ID_HINTS[ci])LEAGUE_ID_HINTS[ci]='UEFA Uluslar Ligi';
    else if(/avrupa|europa/i.test(n)&&!/konferans|conference/i.test(n)&&!LEAGUE_ID_HINTS[ci])LEAGUE_ID_HINTS[ci]='UEFA Avrupa Ligi';
  }
}
function isDailyComp(ci){return !!DAILY_COMP_IDS[ci];}
function dailyEventName(e){
  return e.n||e.hn||((e.hn||'')+(e.an?(' – '+e.an):''))||'Günlük bahis';
}
function leagueNameOf(ci){
  if(ci===WC_CI)return 'Dünya Kupası';
  return COMPS[ci]||LEAGUE_ID_HINTS[ci]||('Lig '+ci);
}
function getLeagueAllow(idOrLabel){
  for(var i=0;i<LEAGUE_ALLOW.length;i++){
    if(LEAGUE_ALLOW[i].id===idOrLabel||LEAGUE_ALLOW[i].label===idOrLabel||LEAGUE_ALLOW[i].test(idOrLabel))return LEAGUE_ALLOW[i];
  }
  return null;
}
function findMasterLeague(ci, eventName){
  if(eventName&&/\(k\)|kadın|women|frauen|bayan|u1[89]|u2[01]|u23/i.test(eventName)) return null;

  // 1. Günlük bahis kontrolü
  if(isDailyComp(ci)){
    var hint=LEAGUE_ID_HINTS[ci]||'Günlük Bahis';
    var found=getLeagueAllow(hint);
    return found||{id:'daily-'+ci,label:hint,country:'🌍 Günlük',def:true,test:function(){return true;}};
  }

  // 2. Doğrudan LEAGUE_ID_HINTS kontrolü (UEFA Şampiyonlar Ligi, Konferans vs.)
  if(LEAGUE_ID_HINTS[ci]){
    var hint=LEAGUE_ID_HINTS[ci];
    var found=getLeagueAllow(hint);
    if(found)return found;
  }

  // 3. İddaa API'den gelen resmi lig adı (COMPS[ci])
  var n=leagueNameOf(ci);
  if(n&&!/^Lig\s*\d+$/i.test(n)){
    for(var j=0;j<LEAGUE_ALLOW.length;j++){
      if(LEAGUE_ALLOW[j].test(n))return LEAGUE_ALLOW[j];
    }
  }

  // 4. Bilinen kesin yerel lig ID'leri
  if(ci===586||ci===60447||ci===381) return getLeagueAllow('fr-ligue1');
  if(ci===45||ci===347) return getLeagueAllow('de-bundesliga');
  if(ci===1983) return getLeagueAllow('tr-kupa');
  if(ci===1980) return getLeagueAllow('tr-1lig');
  if(ci===584) return getLeagueAllow('tr-super');
  if(ci===573||ci===1873||ci===571) return getLeagueAllow('no-eliteserien');
  if(ci===202||ci===997) return getLeagueAllow('pl-ekstraklasa');
  if(ci===569||ci===302) return getLeagueAllow('dk-superliga');
  if(ci===345||ci===1258||ci===51266) return getLeagueAllow('cz-first');
  if(ci===1912||ci===49356) return getLeagueAllow('ro-liga1');
  if(ci===5578) return getLeagueAllow('rs-super');
  if(ci===58615||ci===5441) return getLeagueAllow('gr-super');
  if(ci===57705) return getLeagueAllow('ch-super');
  if(ci===1209) return getLeagueAllow('at-bundesliga');

  return null;
}
function isMasterAllowedLeague(ci, eventName){
  return !!findMasterLeague(ci, eventName);
}
function matchAllowedLeague(ci, eventName){
  var candidate=findMasterLeague(ci, eventName);
  if(!candidate)return null;
  if(candidate.id&&candidate.id.indexOf('daily-')===0)return candidate;
  if(isLeagueActive(candidate.id))return candidate;
  return null;
}
function isAllowedLeague(ci, eventName){return !!matchAllowedLeague(ci, eventName);}
function allowedLeagueLabel(ci, eventName){
  var m=findMasterLeague(ci, eventName);
  return m?m.label:leagueNameOf(ci);
}
function allowedLeagueOrder(ci, eventName){
  var m=findMasterLeague(ci, eventName);
  if(!m)return 999;
  for(var i=0;i<LEAGUE_ALLOW.length;i++){if(LEAGUE_ALLOW[i]===m||LEAGUE_ALLOW[i].id===m.id||LEAGUE_ALLOW[i].label===m.label)return i;}
  return 999;
}
var MKT_NAMES={1:'Maç Sonucu',4:'Maç Sonucu',14:'Alt/Üst',36:'2. Yarı Sonucu',47:'İlk Yarı Sonucu',60:'1. Yarı Alt/Üst',63:'İY Alt/Üst',77:'1. Yarı Çifte Şans',88:'İlk Yarı Sonucu',89:'Karşılıklı Gol',91:'Tek/Çift',92:'Çifte Şans',100:'Handikaplı MS',101:'Alt/Üst',12:'Handikaplı MS',129:'Çifte Şans',131:'Karş. Gol Var/Yok',136:'Tek/Çift',603:'Ev Sahibi Alt/Üst',604:'Deplasman Alt/Üst',625:'İY Çifte Şans',719:'1. Yarı Tek/Çift',720:'1. Yarı Karşılıklı Gol',722:'Ev Sahibi 1. Yarı Alt/Üst',723:'Deplasman 1. Yarı Alt/Üst',821:'2. Yarı Karşılıklı Gol'};
function formatSov(sov){
  if(sov==null||sov==='')return '';
  var s=String(sov).trim();
  if(/^\d+\s*:\s*\d+$/.test(s))return s.replace(/\s/g,'');
  if(/^\d+[\.,]\d+$/.test(s))return s.replace(',', '.');
  var n=parseFloat(s.replace(',','.'));
  if(isNaN(n))return s;
  if(n<0)return '0:'+String(Math.abs(n)).replace(/\.0$/,'');
  if(n>0)return String(n).replace(/\.0$/,'')+':0';
  if(n===0)return '0:0';
  return s;
}
function formatMarketLabel(n,sov){
  if(!n)return '';
  var h=formatSov(sov);
  n=String(n).replace(/\{h\}/gi,h?'('+h+')':'').replace(/\{0\}/g,h?'('+h+')':'').replace(/\{\d+\}/g,'');
  return n.replace(/\(\s*\)/g,h?'('+h+')':'').replace(/\s{2,}/g,' ').trim();
}
function formatPickName(n,sov){
  if(!n)return '';
  var h=formatSov(sov);
  n=String(n).replace(/\{h\}/gi,h).replace(/\{0\}/g,h).replace(/\{\d+\}/g,'');
  return n.replace(/\(\s*\)/g,h?'('+h+')':'').replace(/\s{2,}/g,' ').trim();
}
function mktLabel(m){
  if(m.nm)return formatMarketLabel(m.nm,m.sov);
  var n=MKT_NAMES[m.st]||('Market #'+m.st);
  var h=formatSov(m.sov);
  return h?n+' ('+h+')':n;
}
function evDate(e){return dstr(new Date(e.d*1000));}

/* =================== [MODULE: iddaa.js] =================== */
"use strict";
/* ============ İDDAA — doğrudan telefondan (Apps Script proxy'si atlanır) ============ */
var IDDAA='https://sportsbookv2.iddaa.com/sportsbook';
function iddaaFetch(path){
  return fetch(IDDAA+path,{credentials:'omit'}).then(function(r){
    if(!r.ok)throw new Error('iddaa '+r.status);
    return r.json();
  });
}
function getMktCfg(){
  try{
    var c=JSON.parse(localStorage.getItem('kk-mcfg')||'null');
    if(c&&c.t&&Date.now()-c.t<21600000)return Promise.resolve(c.d);
  }catch(e){}
  return iddaaFetch('/get_market_config').then(function(j){
    var out={},m=(j.data&&j.data.m)||{};
    for(var k in m){if(m[k]&&m[k].n)out[k]=m[k].n;}
    try{localStorage.setItem('kk-mcfg',JSON.stringify({t:Date.now(),d:out}));}catch(e){}
    return out;
  });
}
function resolveMktName(cfg,t,st,sov){
  var n=cfg[t+'_'+st]||cfg['1_'+st]||cfg['2_'+st]||cfg['4_'+st];
  if(!n)return null;
  return formatMarketLabel(n,sov);
}
function invalidateBulletinCache(){
  try{localStorage.removeItem('kk-ev-v5');}catch(e){}
}

function buildBulletinClient(forceFresh){
  var comps={};
  try{
    var cc=JSON.parse(localStorage.getItem('kk-comps-v5')||'null');
    if(cc&&cc.t&&Date.now()-cc.t<21600000)comps=cc.d;
  }catch(e){}
  if(comps&&Object.keys(comps).length)COMPS=comps;

  if(!forceFresh){
    try{
      var hit=JSON.parse(localStorage.getItem('kk-ev-v5')||'null');
      // Boş sonucu cache'ten kullanma — tek cihazda "0 maç" kilitlenmesin
      if(hit&&hit.t&&Date.now()-hit.t<2700000&&(hit.events||[]).length){
        if(hit.comps)COMPS=hit.comps;
        var curHash=(typeof getActiveLeagueIdsString==='function')?getActiveLeagueIdsString():'';
        var hashMismatch=!hit.cfgHash||(curHash&&hit.cfgHash!==curHash);
        /* Cache'de izin verilmeyen lig varsa VEYA lig ayarları değiştiyse yeniden çek */
        var hasStale=hashMismatch||(hit.events||[]).some(function(e){return !isDailyComp(e.ci)&&!isAllowedLeague(e.ci, (e.hn||'')+' '+(e.an||''));});
        if(!hasStale)return Promise.resolve(hit);
      }
    }catch(e){}
  }
  return Promise.all([
    Object.keys(comps).length?Promise.resolve(comps):iddaaFetch('/competitions').then(function(cj){
      (cj.data||[]).forEach(function(c){comps[c.i]=c.n||c.sn||'';});
      try{localStorage.setItem('kk-comps-v5',JSON.stringify({t:Date.now(),d:comps}));}catch(e){}
      return comps;
    }).catch(function(){return {};}),
    iddaaFetch('/played-event-percentage?sportType=1').then(function(pj){return pj.data||{};}).catch(function(){return {};}),
    getMktCfg().catch(function(){return {};})
  ]).then(function(res){
    comps=res[0];COMPS=comps;registerDailyComps(comps);var pp=res[1],cfg=res[2],map={};
    return Promise.all(['0','1'].map(function(tp){
      return iddaaFetch('/events?st=1&type='+tp+'&version=0').then(function(j){
        ((j.data&&j.data.events)||[]).forEach(function(e){
          if(e.sid!==1)return;
          if(!isDailyComp(e.ci)&&!isMasterAllowedLeague(e.ci, (e.hn||'')+' '+(e.an||'')))return; /* sadece izin verilen ligler */
          var ms=null,mm=null,list=e.m||[];
          // 1. Config üzerinden tam eşleşme (devre sonuçları t===2 kesinlikle hariç)
          for(var q=0;q<list.length;q++){
            if(list[q].t===2)continue;
            var nm=resolveMktName(cfg,list[q].t,list[q].st,'');
            if(nm==='Maç Sonucu'&&(list[q].o||[]).length===3){mm=list[q];break;}
          }
          // 2. Standart İddaa Maç Sonucu: t===1 ve st===1 (veya st===4)
          if(!mm)mm=list.filter(function(x){
            var o=x.o||[];
            if(o.length!==3||x.sov)return false;
            return (x.t===1||!x.t)&&(x.st===1||x.st===4);
          })[0];
          // 3. Fallback: Kesinlikle devre/yarı (t===2, st===36/88/100) olmayan 3 ihtimalli market
          if(!mm)mm=list.filter(function(x){
            var o=x.o||[];
            if(o.length!==3||x.sov)return false;
            if(x.t===2||x.st===36||x.st===88||x.st===100)return false;
            return (x.st===1||x.st===4||(o[0].n==='1'&&o[1].n==='0'&&o[2].n==='2'));
          })[0];
          if(mm)ms={i:mm.i,o:mm.o.map(function(o){return{no:o.no,odd:o.odd,n:o.n};})};
          var rec={i:e.i,hn:e.hn,an:e.an,ci:e.ci,d:e.d,ms:ms,hasM:(e.m||[]).length>0,
            pp:(pp[e.i]!=null?pp[e.i]:(pp[e.bri]!=null?pp[e.bri]:null))};
          var mKey=(e.bri&&e.bri>0)?('bri_'+e.bri):((e.hn&&e.an)?('teams_'+(e.hn||'').trim().toLowerCase()+'__'+(e.an||'').trim().toLowerCase()+'__'+Math.floor((e.d||0)/3600)):('id_'+e.i));
          var cur=map[mKey];
          if(!cur){map[mKey]=rec;return;}
          if(!cur.ms&&ms){map[mKey]=rec;return;}
          if(!cur.hasM&&rec.hasM){map[mKey]=rec;return;}
          if(cur.ms&&!ms)return;
          if(cur.hasM&&!rec.hasM)return;
          if(cur.pp==null&&rec.pp!=null)cur.pp=rec.pp;
          map[mKey]=rec;
        });
      }).catch(function(){});
    })).then(function(){
      var allEvs=Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return a.d-b.d;});
      var daily=[], evs=[];
      allEvs.forEach(function(e){
        if(isDailyComp(e.ci)){
          daily.push({i:e.i,n:dailyEventName(e),ci:e.ci,d:e.d,hasM:!!e.hasM});
        }else evs.push(e);
      });
      return iddaaFetch('/events?st=1&type=2&version=0').then(function(j2){
        var specials=[];
        ((j2.data&&j2.data.events)||[]).forEach(function(e){
          if(e.sid!==1)return;
          if(!isDailyComp(e.ci)&&!isMasterAllowedLeague(e.ci, e.n||((e.hn||'')+' '+(e.an||''))))return; /* sadece izin verilen ligler */
          specials.push({i:e.i,n:e.n||((e.hn||'')+' - '+(e.an||'')),ci:e.ci,d:e.d,hasM:(e.m||[]).length>0});
        });
        var curHash=(typeof getActiveLeagueIdsString==='function')?getActiveLeagueIdsString():'';
        var payload={t:Date.now(),events:evs,comps:comps,specials:specials,daily:daily,cfgHash:curHash};
        if(evs.length){try{localStorage.setItem('kk-ev-v5',JSON.stringify(payload));}catch(e){}}
        else{try{localStorage.removeItem('kk-ev-v5');}catch(e){}}
        return payload;
      }).catch(function(){
        var curHash=(typeof getActiveLeagueIdsString==='function')?getActiveLeagueIdsString():'';
        var payload={t:Date.now(),events:evs,comps:comps,specials:[],daily:daily,cfgHash:curHash};
        if(evs.length){try{localStorage.setItem('kk-ev-v5',JSON.stringify(payload));}catch(e){}}
        else{try{localStorage.removeItem('kk-ev-v5');}catch(e){}}
        return payload;
      });
    });
  });
}
function fetchEventDetailClient(evId,forceFresh){
  var key='kk-evd'+evId;
  if(!forceFresh){
    try{
      var hit=JSON.parse(localStorage.getItem(key)||'null');
      if(hit&&hit.t&&Date.now()-hit.t<180000)return Promise.resolve(hit.d);
    }catch(e){}
  }
  return Promise.all([getMktCfg().catch(function(){return {};}),iddaaFetch('/event/'+Number(evId))]).then(function(res){
    var cfg=res[0],e=res[1].data||{};
    var out={i:e.i,hn:e.hn,an:e.an,n:e.n||'',d:e.d,ci:e.ci,
      m:(e.m||[]).map(function(m){
        return{i:m.i,st:m.st,sov:m.sov||'',nm:resolveMktName(cfg,m.t,m.st,m.sov),
          o:(m.o||[]).map(function(o){return{no:o.no,odd:o.odd,n:formatPickName(o.n,m.sov)};})};
      })};
    try{localStorage.setItem(key,JSON.stringify({t:Date.now(),d:out}));}catch(e){}
    return out;
  });
}
function fetchLiveScoresClient(ids){
  ids=(ids||[]).slice(0,20);
  if(!ids.length)return Promise.resolve({});
  return Promise.all(ids.map(function(id){
    return iddaaFetch('/event/'+Number(id)).then(function(j){
      var d=j.data,sc=d&&d.sc;if(!sc)return null;
      var ht=sc.ht||{},at=sc.at||{};
      return{id:id,v:{
        h:Number(ht.r)||0,a:Number(at.r)||0,
        hh:ht.ht!=null?Number(ht.ht):null,ah:at.ht!=null?Number(at.ht):null,
        he:Number(ht.et)||0,ae:Number(at.et)||0,
        min:sc.min||0,ps:Number(sc.s)||0,
        hc:Number(ht.co)||0,ac:Number(at.co)||0,
        hco:Number(ht.hco)||0,aco:Number(at.hco)||0,
        hy:Number(ht.yc)||0,ay:Number(at.yc)||0,
        hr:Number(ht.rc)||0,ar:Number(at.rc)||0
      }};
    }).catch(function(){return null;});
  })).then(function(rows){
    var out={};rows.forEach(function(r){if(r)out[r.id]=r.v;});return out;
  });
}

/* =================== [MODULE: settle.js] =================== */
"use strict";
/* ============ OTOMATİK SONUÇ (İddaa skor → tuttu/yattı) ============ */
function normSettle(s){
  return String(s||'').toLowerCase()
    .replace(/ğ/g,'g').replace(/ü/g,'u').replace(/ş/g,'s')
    .replace(/ı/g,'i').replace(/ö/g,'o').replace(/ç/g,'c')
    .replace(/â/g,'a').replace(/î/g,'i').replace(/û/g,'u')
    .replace(/\s+/g,' ').trim();
}
function settleLine(text){
  var s=String(text||'');
  var m=s.match(/\((\d+[.,]\d+|\d+)\)/);
  if(m)return parseFloat(m[1].replace(',','.'));
  m=s.match(/(?:alt\/?ust|alti\/?ustu|ust|alt|over|under)\s*[:(]?\s*(\d+[.,]\d+|\d+)/i);
  if(m)return parseFloat(m[1].replace(',','.'));
  m=s.match(/(\d+[.,]\d+)/);
  if(m)return parseFloat(m[1].replace(',','.'));
  return null;
}
function settleMsCode(h,a){return h>a?'1':(h<a?'2':'0');}
function settleOverUnder(total,line,pick){
  if(line==null||isNaN(line))return null;
  var p=normSettle(pick);
  var isOver=/^ust|over/.test(p)||/(^|\s)ust(\s|$)/.test(p);
  var isUnder=/^alt|under/.test(p)||/(^|\s)alt(\s|$)/.test(p);
  if(!isOver&&!isUnder)return null;
  if(total===line)return 'void';
  var over=total>line;
  if(isOver)return over?'won':'lost';
  return over?'lost':'won';
}
function settleBtts(h,a,pick){
  var p=normSettle(pick),yes=h>0&&a>0;
  if(/^var|yes|evet/.test(p)||/\bvar\b/.test(p))return yes?'won':'lost';
  if(/^yok|no|hayir/.test(p)||/\byok\b/.test(p))return yes?'lost':'won';
  return null;
}
/** Skor final mi? ps: 2=İY, 3=2.Yarı, 4=Devre, ≥5=bitmiş (İddaa). */
function scoreIsFinal(sc,ko){
  if(!sc)return false;
  var age=ko!=null?Math.max(0,Date.now()/1000-Number(ko)):0;
  var ps=Number(sc.ps)||0,min=Number(sc.min)||0;
  if(ps>=5||ps===100||sc.isFinished||sc.st===100||sc.s===100)return true;
  if(ps===3&&min>=90)return true;
  if(age>=110*60&&(sc.h!=null&&sc.a!=null))return true;
  if(age>=120*60)return true;
  return false;
}
function regulationScore(sc){
  var h=Number(sc.h)||0,a=Number(sc.a)||0;
  var he=Number(sc.he)||0,ae=Number(sc.ae)||0;
  return{h:Math.max(0,h-he),a:Math.max(0,a-ae)};
}
/**
 * Bilinen marketleri skorla işaretle. Tanınmayan / oyuncu-özel → null (elle kalsın).
 * @returns {'won'|'lost'|'void'|null}
 */
function gradeSelection(sel,sc){
  if(!sel||!sc||!scoreIsFinal(sc,sel.ko))return null;
  var mkt=normSettle(sel.market),pick=normSettle(sel.pick);
  if(!mkt||!pick)return null;
  // Elle bırak: oyuncu / karma özel / kaleci / hakem / xG vb.
  if(/oyuncu|kaleci|hakem|monitor|xg|direkten|faul yapar|sut ceker|isabetli|tur atlar/.test(mkt))return null;
  if(/karsilasma ozel|ozel bahis/.test(mkt)&&!/korner|alt|ust|gol|mac sonucu|cift|tek/.test(mkt))return null;

  var reg=regulationScore(sc);
  var h=reg.h,a=reg.a,tot=h+a;
  var hh=sc.hh!=null?Number(sc.hh):null,ah=sc.ah!=null?Number(sc.ah):null;
  var corners=(Number(sc.hc)||0)+(Number(sc.ac)||0);
  var cornersHt=(Number(sc.hco)||0)+(Number(sc.aco)||0);

  // --- Karşılıklı gol ---
  if(/kars(ilikli)?\.?\s*gol|kg var\/?yok|^kg$/.test(mkt)&&!/alt|ust|mac sonucu/.test(mkt)){
    return settleBtts(h,a,pick);
  }

  // --- Maç sonucu ---
  if(/^(mac sonucu|ms)$/.test(mkt)||mkt==='mac sonucu'||!mkt||/ms|mac/.test(mkt)){
    var code=settleMsCode(h,a);
    if(/^(1|ms 1|ev sahibi)$/.test(pick))return code==='1'?'won':'lost';
    if(/^(0|x|beraberlik|ms 0)$/.test(pick))return code==='0'?'won':'lost';
    if(/^(2|ms 2|deplasman)$/.test(pick))return code==='2'?'won':'lost';
  }

  // --- Çifte şans ---
  if(/cifte sans|cifte sans/.test(mkt)){
    var ms=settleMsCode(h,a);
    var p=pick.replace(/\s+/g,'').replace('x','0');
    if(p==='10'||p==='1-0'||p==='1x')return (ms==='1'||ms==='0')?'won':'lost';
    if(p==='12'||p==='1-2')return (ms==='1'||ms==='2')?'won':'lost';
    if(p==='02'||p==='0-2'||p==='x2')return (ms==='0'||ms==='2')?'won':'lost';
  }

  // --- Tek/Çift ---
  if(/tek\/?cift|^tek cift$/.test(mkt)){
    var odd=tot%2===1;
    if(/^tek/.test(pick))return odd?'won':'lost';
    if(/^cift/.test(pick))return odd?'lost':'won';
  }

  // --- 1. yarı sonucu ---
  if(/1\.?\s*yari sonucu|iy sonucu|ilk yari sonucu/.test(mkt)){
    if(hh==null||ah==null)return null;
    var hc=settleMsCode(hh,ah);
    if(/^(1|ms 1)$/.test(pick))return hc==='1'?'won':'lost';
    if(/^(0|x)$/.test(pick))return hc==='0'?'won':'lost';
    if(/^(2|ms 2)$/.test(pick))return hc==='2'?'won':'lost';
  }

  // --- Korner alt/üst ---
  if(/korner/.test(mkt)&&/alt|ust/.test(mkt)){
    var lineK=settleLine(mkt);if(lineK==null)lineK=settleLine(pick);
    var useHt=/1\.?\s*yari|iy /.test(mkt);
    var val=useHt?cornersHt:corners;
    if(useHt&&(sc.hco==null&&sc.aco==null)&&cornersHt===0&&!scoreIsFinal(sc,sel.ko))return null;
    return settleOverUnder(val,lineK,pick.replace(/.*\b(alt|ust)\b.*/,'$1'));
  }

  // --- Ev / dep takım alt-üst ---
  if(/(ev sahibi|home).*(alt|ust)|(alt|ust).*(ev sahibi)/.test(mkt)){
    var lineH=settleLine(mkt);if(lineH==null)lineH=settleLine(pick);
    var useHtH=/1\.?\s*yari|iy /.test(mkt);
    if(useHtH&&hh==null)return null;
    return settleOverUnder(useHtH?hh:h,lineH,pick);
  }
  if(/(deplasman|away).*(alt|ust)|(alt|ust).*(deplasman)/.test(mkt)){
    var lineA=settleLine(mkt);if(lineA==null)lineA=settleLine(pick);
    var useHtA=/1\.?\s*yari|iy /.test(mkt);
    if(useHtA&&ah==null)return null;
    return settleOverUnder(useHtA?ah:a,lineA,pick);
  }

  // --- 1. yarı alt/üst ---
  if(/1\.?\s*yari.*alt|iy alt|ilk yari.*alt/.test(mkt)){
    if(hh==null||ah==null)return null;
    var lineIy=settleLine(mkt);if(lineIy==null)lineIy=settleLine(pick);
    return settleOverUnder(hh+ah,lineIy,pick);
  }

  // --- Maç sonucu + Alt/Üst ---
  if(/mac sonucu.*alt|ms.*alt/.test(mkt)&&/ust|alt/.test(mkt)){
    var lineC=settleLine(mkt);if(lineC==null)lineC=settleLine(pick);
    var msPart=null,ouPart=null;
    var pm=pick.match(/^(1|0|2|x)\s*ve\s*(alt|ust)/i)||pick.match(/^(alt|ust)\s*ve\s*(1|0|2|x)/i);
    if(pm){
      if(/^(1|0|2|x)$/i.test(pm[1])){msPart=pm[1].toLowerCase();ouPart=pm[2];}
      else{ouPart=pm[1];msPart=pm[2].toLowerCase();}
    }else{
      if(/\b1\b/.test(pick)&&!/\b2\b/.test(pick))msPart='1';
      else if(/\b2\b/.test(pick))msPart='2';
      else if(/\b0\b|\bx\b/.test(pick))msPart='0';
      if(/\bust\b/.test(pick))ouPart='ust';
      else if(/\balt\b/.test(pick))ouPart='alt';
    }
    if(!msPart||!ouPart||lineC==null)return null;
    if(msPart==='x')msPart='0';
    var msOk=settleMsCode(h,a)===msPart;
    var ou=settleOverUnder(tot,lineC,ouPart);
    if(ou==='void')return 'void';
    return(msOk&&ou==='won')?'won':'lost';
  }

  // --- Alt/Üst + KG ---
  if(/alt.*ust.*gol|ust.*gol|kg/.test(mkt)&&/alt|ust/.test(mkt)&&/gol|kg|kars/.test(mkt)){
    var lineG=settleLine(mkt);if(lineG==null)lineG=settleLine(pick);
    var wantOver=/\bust\b/.test(pick),wantUnder=/\balt\b/.test(pick);
    var wantYes=/\bvar\b/.test(pick),wantNo=/\byok\b/.test(pick);
    if((!wantOver&&!wantUnder)||(!wantYes&&!wantNo)||lineG==null)return null;
    var ou2=settleOverUnder(tot,lineG,wantOver?'ust':'alt');
    var kg=settleBtts(h,a,wantYes?'var':'yok');
    if(ou2==='void')return 'void';
    return(ou2==='won'&&kg==='won')?'won':'lost';
  }

  // --- Gol yemeden kazanır (Win to Nil) ---
  if(/gol yemeden|yemeden kazan|win to nil/.test(mkt)||/gol.*yemeden/.test(pick)){
    var isH=/ev|1|var|evet/.test(pick)||(/ev/.test(mkt)&&!/yok|hayir/.test(pick));
    var isA=/dep|2/.test(pick)||(/dep/.test(mkt)&&!/yok|hayir/.test(pick));
    if(isH)return (h>a && a===0)?'won':'lost';
    if(isA)return (a>h && h===0)?'won':'lost';
  }

  // --- Kalesini gole kapatır / Gol yemez ---
  if(/gol yemez|kalesini gole kapat|clean sheet/.test(mkt)){
    var isH2=/ev|1/.test(mkt)||/ev|1/.test(pick);
    var isA2=/dep|2/.test(mkt)||/dep|2/.test(pick);
    var isYes2=!/yok|hayir/.test(pick);
    if(isH2)return ((a===0)===isYes2)?'won':'lost';
    if(isA2)return ((h===0)===isYes2)?'won':'lost';
  }

  // --- Düz alt/üst (toplam gol) ---
  if(/(^| )alt\/?ust|(^| )alti\/?ustu/.test(mkt)||/^alt ust/.test(mkt)){
    if(/mac sonucu|kars|korner|ev sahibi|deplasman|1\.?\s*yari/.test(mkt))return null;
    var lineT=settleLine(mkt);if(lineT==null)lineT=settleLine(pick);
    return settleOverUnder(tot,lineT,pick);
  }

  return null;
}
function mergeLiveCache(map){
  APP.liveCache=APP.liveCache||{};
  Object.keys(map||{}).forEach(function(id){
    var v=map[id];if(!v)return;
    APP.liveCache[id]=Object.assign({},APP.liveCache[id]||{},v,{_at:Date.now()});
  });
  return APP.liveCache;
}
function openLegsForSettle(){
  var out=[];
  (S.coupons||[]).forEach(function(c){
    (c.selections||[]).forEach(function(s){
      if((s.result||'open')!=='open'||!s.eventId)return;
      if(s.ko!=null&&Number(s.ko)*1000>Date.now())return; // başlamadı
      out.push({c:c,s:s});
    });
  });
  return out;
}
var _autoSettleBusy=false;
/**
 * Açık bacakları İddaa skorundan işaretle.
 * Cron / akşam job yedek; buton = hemen elle tetikle.
 */
function autoSettleOpenCoupons(opts){
  opts=opts||{};
  if(_autoSettleBusy){
    if(opts.manual)toast('Sonuç kontrolü zaten çalışıyor…');
    return Promise.resolve(0);
  }
  var legs=openLegsForSettle();
  if(!legs.length){
    if(opts.manual)toast('Bekleyen seçim yok');
    return Promise.resolve(0);
  }
  if(opts.manual)toast('Sonuçlar kontrol ediliyor…');
  var needFetch={};
  legs.forEach(function(L){
    var id=String(L.s.eventId);
    var cached=(APP.liveCache||{})[id];
    var age=L.s.ko!=null?Date.now()-Number(L.s.ko)*1000:0;
    if(age>=0&&age<8*3600*1000)needFetch[id]=1;
    else if(!cached)needFetch[id]=1;
  });
  var ids=Object.keys(needFetch).map(Number).slice(0,20);
  _autoSettleBusy=true;
  var btn=document.getElementById('btnAutoSettle');
  if(btn&&opts.manual){btn.disabled=true;btn.textContent='Kontrol…';}
  var fetchP=ids.length?fetchLiveScoresClient(ids):Promise.resolve({});
  return fetchP.then(function(m){
    mergeLiveCache(m||{});
    APP.live=Object.assign({},APP.live||{},m||{});
    var cache=APP.liveCache||{};
    var changed=[],n=0;
    var byCoupon={};
    legs.forEach(function(L){
      var sc=cache[String(L.s.eventId)];
      if(!sc)return;
      var g=gradeSelection(L.s,sc);
      if(!g)return;
      L.s.result=g;
      n++;
      byCoupon[L.c.id]=L.c;
    });
    Object.keys(byCoupon).forEach(function(id){
      var c=byCoupon[id];
      c.override=null;
      changed.push(c);
    });
    if(!changed.length){
      if(opts.forceUi)updateLiveUI();
      return 0;
    }
    var chain=Promise.resolve();
    changed.forEach(function(c){
      chain=chain.then(function(){
        return sbFetch('coupons?on_conflict=id',{
          method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},
          body:couponToRow(c)
        });
      });
    });

    // AI önerilerini de sonuçlandır
    var aiOpenProps=(S.proposals||[]).filter(function(p){
      return isAiBotProposal(p)&&(!p.result||p.result==='open')&&p.eventId;
    });
    aiOpenProps.forEach(function(p){
      var sc=cache[String(p.eventId)];
      if(!sc)return;
      var g=gradeSelection({eventId:p.eventId,market:p.market,pick:p.pick},sc);
      if(g){
        p.result=g;
        p.cls=g;
        n++;
        chain=chain.then(function(){
          return sbFetch('proposals?id=eq.'+p.id,{
            method:'PATCH',
            headers:{Prefer:'return=minimal'},
            body:JSON.stringify({cls:g})
          }).catch(function(){});
        });
      }
    });
    return chain.then(function(){return sbBootstrap();}).then(function(delta){
      if(delta){S=delta;renderAll();}
      else renderCoupons();
      return n;
    });
  }).then(function(n){
    _autoSettleBusy=false;
    if(btn&&opts.manual){btn.disabled=false;btn.textContent='Otomatik sonuç';}
    if(n>0)toast(n+' seçim otomatik sonuçlandı');
    else if(opts.manual)toast('İşaretlenecek bitmiş seçim yok (özel bahisler elle)');
    return n;
  }).catch(function(e){
    _autoSettleBusy=false;
    if(btn&&opts.manual){btn.disabled=false;btn.textContent='Otomatik sonuç';}
    if(opts.manual)toast('Otomatik sonuç hatası: '+(e.message||e));
    return 0;
  });
}
function resolveLiveSelection(detail, p){
  if(!detail||!detail.m||!detail.m.length)return null;
  var m=null;
  if(p.mktI!=null){
    m=detail.m.filter(function(x){return Number(x.i)===Number(p.mktI);})[0];
  }

  // Self-healing: Maç Sonucu (MS) için yanlış market kontrolü ve otomatik onarım
  var isMs = (p.market==='Maç Sonucu'||p.market==='MS'||/^maç sonucu/i.test(p.market||''));
  if(isMs){
    var isWrong = !m || (m.t===2) || (m.st===36) || (m.st===88);
    if(isWrong){
      var realMs = detail.m.filter(function(x){
        var o=x.o||[];
        if(o.length!==3||x.sov)return false;
        return ((x.t===1||!x.t)&&(x.st===1||x.st===4)) || (x.nm==='Maç Sonucu');
      })[0];
      if(realMs){
        m = realMs;
        p.mktI = realMs.i;
      }
    }
  }

  if(!m||!m.o)return null;

  var o=null;
  if(p.no!=null){
    o=m.o.filter(function(x){return Number(x.no)===Number(p.no);})[0];
  }
  if(!o&&p.pick!=null){
    var pickStr=String(p.pick).trim();
    o=m.o.filter(function(x){
      var on=String(x.n||'').trim();
      return on===pickStr || (pickStr==='1'&&x.no===1) || (pickStr==='0'&&x.no===2) || (pickStr==='X'&&x.no===2) || (pickStr==='2'&&x.no===3);
    })[0];
    if(o)p.no=o.no;
  }
  if(!o)return null;
  return { odd: Number(o.odd), mktI: m.i, no: o.no };
}

function liveOddForSelection(detail,mktI,no){
  if(!detail||!detail.m)return null;
  var m=detail.m.filter(function(x){return Number(x.i)===Number(mktI);})[0];
  if(!m||!m.o)return null;
  var o=m.o.filter(function(x){return Number(x.no)===Number(no);})[0];
  return o!=null?Number(o.odd):null;
}
var _syncProposalOddsBusy=false,_lastProposalOddSync=0;
function syncProposalOddsFromLive(opts){
  opts=opts||{};
  if(_syncProposalOddsBusy)return Promise.resolve(0);
  var props=(S.proposals||[]).filter(function(p){
    return p.eventId&&p.cls!=='uzun'&&!proposalKickoffPassed(p);
  });
  if(!props.length)return Promise.resolve(0);
  var ids={};
  props.forEach(function(p){ids[String(p.eventId)]=1;});
  _syncProposalOddsBusy=true;
  var chain=Promise.resolve(),details={};
  Object.keys(ids).forEach(function(id){
    chain=chain.then(function(){
      return fetchEventDetailClient(Number(id),true).then(function(d){details[id]=d;}).catch(function(){});
    });
  });
  return chain.then(function(){
    var updates=[];
    props.forEach(function(p){
      var evDetail = details[String(p.eventId)];
      var res = resolveLiveSelection(evDetail, p);
      if(!res || !(res.odd > 0)) return;
      var live = res.odd;
      var oddChanged = Math.abs(live - Number(p.odd)) >= 0.001;
      var mktChanged = res.mktI != null && Number(p.mktI) !== Number(res.mktI);
      var noChanged = res.no != null && Number(p.no) !== Number(res.no);

      if(!oddChanged && !mktChanged && !noChanged) return;

      var initOdd = Number(p.initialOdd != null ? p.initialOdd : p.odd) || Number(p.odd) || 1;
      p.initialOdd = initOdd;
      p.odd = live;
      p.mktI = res.mktI;
      p.no = res.no;

      if (typeof storeInitialOdd === 'function') {
        storeInitialOdd(p.id, initOdd);
      }
      var patchBody = { odd: live };
      if (res.mktI != null) patchBody.mkt_i = res.mktI;
      if (res.no != null) patchBody.no = res.no;
      if (typeof SUPABASE_HAS_INITIAL_ODD !== 'undefined' && SUPABASE_HAS_INITIAL_ODD) {
        patchBody.initial_odd = initOdd;
      }
      updates.push({ id: String(p.id), body: patchBody });
    });
    if(!updates.length){
      _syncProposalOddsBusy=false;
      _lastProposalOddSync=Date.now();
      return 0;
    }
    return Promise.all(updates.map(function(u){
      return sbFetch('proposals?id=eq.'+encodeURIComponent(u.id),{
        method:'PATCH',
        headers:{Prefer:'return=minimal'},
        body: u.body
      }).catch(function(){});
    })).then(function(){
      _syncProposalOddsBusy=false;
      _lastProposalOddSync=Date.now();
      renderProps();
      if(opts.toast)toast(updates.length+' öneri oranı güncellendi');
      return updates.length;
    });
  }).catch(function(){
    _syncProposalOddsBusy=false;
    return 0;
  });
}
function maybeSyncProposalOdds(force){
  if(_syncProposalOddsBusy)return Promise.resolve(0);
  if(!force&&Date.now()-_lastProposalOddSync<60000)return Promise.resolve(0);
  return syncProposalOddsFromLive({toast:false});
}

function fetchEvents(){
  var btn=document.getElementById('btnFetch');
  btn.disabled=true;btn.innerHTML='<span class="spin"></span> Yükleniyor…';
  buildBulletinClient(true).then(function(j){
    EV=j.events||[];COMPS=j.comps||{};SPEC=j.specials||[];DAILY=j.daily||[];
    registerDailyComps(COMPS);
    if(!DAILY.length){
      var extra=[];
      EV=EV.filter(function(e){
        if(isDailyComp(e.ci)){
          extra.push({i:e.i,n:dailyEventName(e),ci:e.ci,d:e.d,hasM:!!e.hasM});
          return false;
        }
        return true;
      });
      DAILY=extra;
    }
    var nDaily=DAILY.length;
    document.getElementById('fetchTime').textContent=new Date(j.t).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})+' · '+EV.length+' maç'+(nDaily?(' · '+nDaily+' günlük'):'');
    var n=document.getElementById('apiNotice');
    if(!EV.length){
      n.style.display='block';
      n.textContent='İddaa oranları gelmedi. Wi‑Fi/VPN veya içerik engelleyiciyi kontrol et, sonra tekrar “Oranları getir”e bas.';
    }else{
      n.style.display='none';
    }
    renderLeagueChips();renderMatches();
    loadAiPredictions();
    return syncProposalOddsFromLive({toast:false});
  }).catch(function(e){
    var n=document.getElementById('apiNotice');n.style.display='block';
    n.textContent='Oranlar çekilemedi ('+(e.message||e)+'). Tekrar dene.';
    loadAiPredictions();
  }).finally(function(){btn.disabled=false;btn.textContent='🔄 Oranları Getir';});
}
function filteredEvents(){
  var t=todayStr(),tm=dstr(new Date(Date.now()+864e5));
  var filtered = EV.filter(function(e){
    if(isDailyComp(e.ci))return false;
    if(!isAllowedLeague(e.ci, (e.hn||'')+' '+(e.an||'')))return false;
    if(e.d*1000<=Date.now())return false; // başlamış maç önerilemez
    if(searchQ){
      var q=searchQ.toLowerCase();
      var legLbl=allowedLeagueLabel(e.ci, (e.hn||'')+' '+(e.an||''));
      var matchText=((e.hn||'')+' '+(e.an||'')+' '+legLbl+' '+(COMPS[e.ci]||'')).toLowerCase();
      if(matchText.indexOf(q)<0)return false;
    } else {
      if(dayFilter==='today'&&evDate(e)!==t)return false;
      if(dayFilter==='tomorrow'&&evDate(e)!==tm)return false;
    }
    if(leagueFilter!==null){
      var selMaster=(typeof findMasterLeague==='function')?findMasterLeague(leagueFilter):null;
      var evMaster=(typeof findMasterLeague==='function')?findMasterLeague(e.ci, (e.hn||'')+' '+(e.an||'')):null;
      if(selMaster&&evMaster){
        if(selMaster.id!==evMaster.id)return false;
      }else if(e.ci!==leagueFilter){
        return false;
      }
    }
    return true;
  });
  var dedupMap={};
  filtered.forEach(function(e){
    var mKey=(e.bri&&e.bri>0)?('bri_'+e.bri):((e.hn&&e.an)?('teams_'+(e.hn||'').trim().toLowerCase()+'__'+(e.an||'').trim().toLowerCase()+'__'+Math.floor((e.d||0)/3600)):('id_'+e.i));
    var cur=dedupMap[mKey];
    if(!cur){dedupMap[mKey]=e;return;}
    if(!cur.ms&&e.ms){dedupMap[mKey]=e;return;}
    if(!cur.hasM&&e.hasM){dedupMap[mKey]=e;return;}
  });
  return Object.keys(dedupMap).map(function(k){return dedupMap[k];}).sort(function(a,b){return a.d-b.d;});
}
function renderLeagueChips(){
  var el=document.getElementById('leagueChips');
  if(!el)return;
  if(leagueFilter!=null&&!isAllowedLeague(leagueFilter))leagueFilter=null;
  var seen={},list=[];
  var source=specMode?SPEC.concat(DAILY):EV;
  source.forEach(function(e){
    if(!isAllowedLeague(e.ci, (e.hn||'')+' '+(e.an||'')))return;
    var lbl=allowedLeagueLabel(e.ci, (e.hn||'')+' '+(e.an||''));
    if(seen[lbl])return;
    seen[lbl]=1;
    list.push({ci:e.ci, label:lbl});
  });
  list.sort(function(a,b){return allowedLeagueOrder(a.ci)-allowedLeagueOrder(b.ci)||String(a.label).localeCompare(String(b.label),'tr');});
  el.innerHTML='<button type="button" class="chip lf '+(leagueFilter==null?'on':'')+'" data-ci="">Tümü</button>'+list.map(function(item){
    var isSel = false;
    if(leagueFilter!==null){
      var selMaster = (typeof findMasterLeague==='function')?findMasterLeague(leagueFilter):null;
      var itmMaster = (typeof findMasterLeague==='function')?findMasterLeague(item.ci):null;
      isSel = (selMaster&&itmMaster) ? (selMaster.id===itmMaster.id) : (leagueFilter===item.ci);
    }
    return '<button type="button" class="chip lf '+(isSel?'on':'')+'" data-ci="'+item.ci+'">'+esc(item.label)+'</button>';
  }).join('');
  el.querySelectorAll('.lf').forEach(function(b){
    b.onclick=function(){
      var targetCi=b.dataset.ci===''?null:Number(b.dataset.ci);
      leagueFilter=targetCi;
      // Seçili ligde mevcut gün filtresinde maç yoksa ama ileri günlerde varsa, gün filtresini 'Tümü' yap
      if(leagueFilter!==null&&dayFilter!=='all'){
        var t=todayStr(),tm=dstr(new Date(Date.now()+864e5));
        var hasMatchesCurrentDay=EV.some(function(e){
          var selMaster = (typeof findMasterLeague==='function')?findMasterLeague(leagueFilter):null;
          var evMaster = (typeof findMasterLeague==='function')?findMasterLeague(e.ci, (e.hn||'')+' '+(e.an||'')):null;
          var matchLeague = (selMaster&&evMaster)?(selMaster.id===evMaster.id):(e.ci===leagueFilter);
          if(!matchLeague||isDailyComp(e.ci)||e.d*1000<=Date.now())return false;
          var ed=evDate(e);
          if(dayFilter==='today'&&ed!==t)return false;
          if(dayFilter==='tomorrow'&&ed!==tm)return false;
          return true;
        });
        if(!hasMatchesCurrentDay){
          dayFilter='all';
          document.querySelectorAll('.dayf').forEach(function(x){
            x.classList.toggle('on', x.dataset.day==='all');
          });
          toast(allowedLeagueLabel(leagueFilter)+' maçları için gün filtresi "Tümü" yapıldı');
        }
      }
      renderLeagueChips();
      renderMatches();
    };
  });
}
function isSelected(evId,mktI,no){return draft().some(function(s){return s.eventId===evId&&s.mktI===mktI&&s.no===no;});}
var popSort=false,specMode=false,SPEC=[],DAILY=[];
function renderSpecialCard(s,opts){
  opts=opts||{};
  var when=s.d?new Date(s.d*1000).toLocaleDateString('tr-TR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'Uzun vadeli';
  var sub=opts.daily?'Günlük bahis · Son: '+when:'Son: '+when;
  return '<div class="match-card"><div class="match-card-top">'+
    '<div class="match-teams"><b>'+esc(s.n)+'</b><small>'+sub+'</small></div>'+
    '<button type="button" class="btn tiny primary match-more" data-detail="'+s.i+'">Oranlar</button></div></div>';
}
function renderSpecials(){
  var el=document.getElementById('matchList');
  var specList=SPEC.filter(function(s){
    if(!isAllowedLeague(s.ci))return false;
    if(leagueFilter!==null&&s.ci!==leagueFilter)return false;
    return true;
  });
  var dailyList=DAILY.filter(function(s){
    if(!isAllowedLeague(s.ci))return false;
    if(leagueFilter!==null&&s.ci!==leagueFilter)return false;
    return true;
  });
  if(searchQ){
    var q=searchQ.toLocaleLowerCase('tr');
    specList=specList.filter(function(s){return (s.n||'').toLocaleLowerCase('tr').indexOf(q)>=0;});
    dailyList=dailyList.filter(function(s){return (s.n||'').toLocaleLowerCase('tr').indexOf(q)>=0;});
  }
  var allowedSpec=SPEC.filter(function(s){return isAllowedLeague(s.ci);}).length;
  var allowedDaily=DAILY.filter(function(s){return isAllowedLeague(s.ci);}).length;
  if(!specList.length&&!dailyList.length){
    el.innerHTML='<div class="muted" style="padding:12px">'+(
      !SPEC.length&&!DAILY.length?'Özel / günlük listesi boş — "Oranları Getir"e bas.':
      !allowedSpec&&!allowedDaily?'Seçili liglerde özel veya günlük bahis yok.':
      searchQ?'Aramaya uyan özel etkinlik yok.':
      'Bu filtrede özel etkinlik yok.'
    )+'</div>';
    return;
  }
  var html='';
  if(specList.length){
    var by={};specList.forEach(function(s){(by[s.ci]=by[s.ci]||[]).push(s);});
    var cis=Object.keys(by).map(Number).sort(function(a,b){return allowedLeagueOrder(a)-allowedLeagueOrder(b);});
    html+=cis.map(function(ci){
      return '<div class="grp-title"><strong>'+esc(allowedLeagueLabel(ci))+'</strong></div>'+by[ci].slice(0,100).map(function(s){return renderSpecialCard(s);}).join('');
    }).join('');
  }
  if(dailyList.length){
    var dby={};dailyList.forEach(function(s){(dby[s.ci]=dby[s.ci]||[]).push(s);});
    var dcis=Object.keys(dby).map(Number).sort(function(a,b){return allowedLeagueOrder(a)-allowedLeagueOrder(b);});
    html+='<div class="grp-title uzun"><strong>Günlük bahis</strong><span>UCL · Avrupa · Konferans</span></div>';
    html+=dcis.map(function(ci){
      return '<div class="grp-title plase" style="margin-top:6px"><strong>'+esc(allowedLeagueLabel(ci))+'</strong></div>'+dby[ci].slice(0,50).map(function(s){return renderSpecialCard(s,{daily:true});}).join('');
    }).join('');
  }
  el.innerHTML=html;
  el.querySelectorAll('[data-detail]').forEach(function(b){b.onclick=function(){openDetail(Number(b.dataset.detail));};});
}
function updateToggleAllLeaguesBtn(){
  var btn=document.getElementById('btnToggleAllLeagues');
  if(!btn)return;
  var secs=[].slice.call(document.querySelectorAll('#matchList .league-sec'));
  if(!secs.length){btn.style.display='none';return;}
  btn.style.display='';
  var allCollapsed=secs.every(function(s){return s.classList.contains('collapsed');});
  btn.textContent=allCollapsed?'Tümünü Aç':'Tümünü Kapat';
}

function renderMatches(){
  if(specMode){renderSpecials();return;}
  var list=filteredEvents();var el=document.getElementById('matchList');
  if(!EV.length){
    el.innerHTML='<div class="empty-state"><p style="color:#9aabcc">Maçları görmek için oranları getir.</p></div>';
    updateToggleAllLeaguesBtn();
    return;
  }
  if(!list.length){
    el.innerHTML='<div class="muted" style="padding:12px">'+(popSort?'Bu filtrede oynanma verisi olan maç yok.':'Seçili liglerde maç yok (şu an bültende olmayabilir).')+'</div>';
    updateToggleAllLeaguesBtn();
    return;
  }

  // Gruplama: Maçları Lige / Organizasyona göre grupla
  var byLeague={};
  list.forEach(function(e){
    var master=(typeof findMasterLeague==='function')?findMasterLeague(e.ci, (e.hn||'')+' '+(e.an||'')):null;
    var lid=master?master.id:('comp_'+e.ci);
    if(!byLeague[lid]){
      var flag=(master&&master.country)?master.country.split(' ')[0]:'⚽';
      var label=allowedLeagueLabel(e.ci, (e.hn||'')+' '+(e.an||''));
      var order=allowedLeagueOrder(e.ci, (e.hn||'')+' '+(e.an||''));
      byLeague[lid]={
        id:lid,
        flag:flag,
        label:label,
        order:order,
        events:[]
      };
    }
    byLeague[lid].events.push(e);
  });

  // Ligleri prestij / önem sırasına göre diz
  var leagueGroups=Object.keys(byLeague).map(function(k){return byLeague[k];});
  leagueGroups.sort(function(a,b){
    return a.order-b.order||a.label.localeCompare(b.label,'tr');
  });

  var html=leagueGroups.map(function(grp){
    if(popSort){
      grp.events.sort(function(a,b){return (b.pp||0)-(a.pp||0);});
    }else{
      grp.events.sort(function(a,b){return (a.d||0)-(b.d||0);});
    }

    var matchCardsHtml=grp.events.map(function(e){
      var d=new Date(e.d*1000);
      var day=d.toLocaleDateString('tr-TR',{day:'2-digit',month:'2-digit'});
      var tm=d.toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'});
      var lg=allowedLeagueLabel(e.ci, (e.hn||'')+' '+(e.an||''));
      var hot=e.pp!=null?'<span class="hot"> · %'+Number(e.pp)+'</span>':'';
      var odds=e.ms?'<div class="match-odds">'+e.ms.o.map(function(o){
        var on=isSelected(e.i,e.ms.i,o.no)?' sel':'';
        return '<button type="button" class="oddbtn'+on+'" data-ev="'+e.i+'" data-mkt="'+e.ms.i+'" data-no="'+o.no+'"><small>'+esc(formatPickName(o.n,''))+'</small><b>'+fmtOdd(o.odd)+'</b></button>';
      }).join('')+'</div>':(e.hasM?'':'<div class="match-closed">Oranlar henüz açılmamış</div>');
      var detLabel='+';
      return '<div class="match-card">'+
        '<div class="match-card-top">'+
          '<div class="match-time" aria-label="Maç saati">'+esc(tm)+'<span>'+esc(day)+'</span></div>'+
          '<div class="match-teams"><b>'+esc(e.hn)+' – '+esc(e.an)+'</b><small>'+esc(tm)+' · '+esc(lg)+hot+'</small></div>'+
          '<button type="button" class="btn tiny primary match-more" data-detail="'+e.i+'" title="Tüm betler">'+detLabel+'</button>'+
        '</div>'+odds+'</div>';
    }).join('');

    var isCollapsed = searchQ ? '' : ' collapsed';
    return '<div class="league-sec' + isCollapsed + '" data-league="'+esc(grp.id)+'">'+
      '<div class="league-sec-head">'+
        '<div class="league-sec-title-wrap">'+
          '<span class="league-sec-flag">'+grp.flag+'</span>'+
          '<span class="league-sec-name">'+esc(grp.label)+'</span>'+
          '<span class="league-sec-count">'+grp.events.length+' Maç</span>'+
        '</div>'+
        '<span class="league-sec-chevron"><ion-icon name="chevron-down-outline"></ion-icon></span>'+
      '</div>'+
      '<div class="league-sec-body">'+matchCardsHtml+'</div>'+
    '</div>';
  }).join('');

  el.innerHTML=html;

  // Lig başlığına tıklandığında aç / kapat
  el.querySelectorAll('.league-sec-head').forEach(function(head){
    head.onclick=function(){
      var sec=head.closest('.league-sec');
      if(sec)sec.classList.toggle('collapsed');
      updateToggleAllLeaguesBtn();
    };
  });

  el.querySelectorAll('.oddbtn').forEach(function(b){b.onclick=function(){
    var e=EV.filter(function(x){return x.i===Number(b.dataset.ev);})[0];if(!e||!e.ms)return;
    var o=e.ms.o.filter(function(x){return x.no===Number(b.dataset.no);})[0];if(!o)return;
    togglePick(e,{i:e.ms.i,st:4,sov:''},o);
  };});
  el.querySelectorAll('[data-detail]').forEach(function(b){b.onclick=function(){openDetail(Number(b.dataset.detail));};});
  updateToggleAllLeaguesBtn();
}
function togglePick(e,m,o){
  var d=draft();
  var idx=-1;
  d.forEach(function(s,i){if(s.eventId===e.i&&s.mktI===m.i&&s.no===o.no)idx=i;});
  if(idx>=0){
    d.splice(idx,1);
    saveDraft();renderMatches();renderBuilder();
    return true;
  }
  var isSpec=!!e.n&&!e.hn; // özel etkinlik (uzun vadeli)
  var candidate={
    eventId:e.i,mktI:m.i,no:o.no,
    match:isSpec?e.n:((e.hn||'')+' – '+(e.an||'')),
    market:mktLabel(m),pick:formatPickName(o.n,m.sov)
  };
  var exist=findSameProposal(candidate);
  if(exist){
    if(exist.by===ME.name||(exist.also||[]).indexOf(ME.name)>=0){
      toast('Bu seçim zaten önerilerinde mevcut: '+candidate.pick);
    }else{
      toast('Bu bahis zaten '+exist.by+' tarafından önerilmiş! Oy vererek destekleyebilirsin.');
    }
    return false;
  }
  d.push({id:uid(),eventId:e.i,mktI:m.i,no:o.no,
    match:candidate.match,
    league:allowedLeagueLabel(e.ci),
    ko:isSpec?null:e.d,cls:isSpec?'uzun':null,
    market:candidate.market,pick:candidate.pick,odd:o.odd,by:ME.name,result:'open'});
  toast('Eklendi: '+candidate.pick+' @'+fmtOdd(o.odd));
  saveDraft();renderMatches();renderBuilder();
  return true;
}
function closeDetailModal(){
  var modal=document.getElementById('modal'),box=document.getElementById('modalBox');
  if(modal){
    modal.classList.remove('open');
    modal.classList.remove('fullscreen');
  }
  if(box){
    box.classList.remove('fullscreen');
  }
}
var SOFA_RAPID_KEY = ''; // Tarayıcıdan doğrudan API kotası tüketimini engelle (0ms match-stats.json önbelleği kullanılır)
var SPORTAPI_HOST = 'sportapi7.p.rapidapi.com';

function sofaClientFetch(path) {
  if (!SOFA_RAPID_KEY) return Promise.resolve(null);
  return fetch('https://' + SPORTAPI_HOST + '/' + path.replace(/^\//, ''), {
    headers: {
      'x-rapidapi-host': SPORTAPI_HOST,
      'x-rapidapi-key': SOFA_RAPID_KEY,
      'User-Agent': 'Clasura/1.0'
    }
  }).then(function(r) { return r.ok ? r.json() : null; }).catch(function() { return null; });
}

function sofaCleanTeamName(n) {
  return String(n || '').replace(/\b(FK|SK|FC|SC|AS|AC|CF|SP|BK|IL|C|R)\b/gi, '').trim();
}

function fetchSofaTeamId(name) {
  var clean = sofaCleanTeamName(name);
  return sofaClientFetch('api/v1/search/teams/' + encodeURIComponent(clean || name)).then(function(data) {
    var teams = (data && data.teams) || [];
    return teams.length ? { id: teams[0].id, name: teams[0].name } : null;
  });
}

function fetchSofaTeamPerf(teamId) {
  return sofaClientFetch('api/v1/team/' + teamId + '/events/last/0').then(function(data) {
    var events = (data && data.events) || [];
    var form = [];
    var gfTot = 0, gaTot = 0;
    events.slice(0, 5).forEach(function(ev) {
      var ht = ev.homeTeam && ev.homeTeam.name;
      var at = ev.awayTeam && ev.awayTeam.name;
      var hs = Number(ev.homeScore && ev.homeScore.current) || 0;
      var as_ = Number(ev.awayScore && ev.awayScore.current) || 0;
      var isHome = ev.homeTeam && (ev.homeTeam.id === teamId);
      var gf = isHome ? hs : as_;
      var ga = isHome ? as_ : hs;
      gfTot += gf;
      gaTot += ga;
      var res = gf > ga ? 'W' : (gf === ga ? 'D' : 'L');
      form.push({ res: res, score: hs + '-' + as_, opp: isHome ? at : ht });
    });
    var cnt = Math.max(form.length, 1);
    return {
      form: form,
      gfTot: gfTot,
      gaTot: gaTot,
      gfAvg: (gfTot / cnt).toFixed(1),
      gaAvg: (gaTot / cnt).toFixed(1)
    };
  });
}

function fetchSofaMissingPlayers(teamId1, teamId2) {
  return sofaClientFetch('teams/get-near-events?teamId=' + teamId1).then(function(near) {
    if (!near) return { home: [], away: [] };
    var matchId = null;
    ['currentEvent', 'nextEvent', 'previousEvent'].forEach(function(k) {
      var ev = near[k];
      if (ev && !matchId) {
        var hid = ev.homeTeam && ev.homeTeam.id;
        var aid = ev.awayTeam && ev.awayTeam.id;
        if ((hid === teamId1 && aid === teamId2) || (hid === teamId2 && aid === teamId1)) {
          matchId = ev.id;
        }
      }
    });
    if (!matchId && near.nextEvent) matchId = near.nextEvent.id;
    if (!matchId && near.currentEvent) matchId = near.currentEvent.id;
    if (!matchId) return { home: [], away: [] };

    return sofaClientFetch('matches/get-lineups?matchId=' + matchId).then(function(l) {
      if (!l) return { home: [], away: [] };
      var hMp = ((l.home && l.home.missingPlayers) || []).map(function(p) {
        return (p.player && p.player.name) || 'Eksik';
      });
      var aMp = ((l.away && l.away.missingPlayers) || []).map(function(p) {
        return (p.player && p.player.name) || 'Eksik';
      });
      return { home: hMp, away: aMp };
    });
  });
}

var PRECACHED_MATCH_STATS = {};
var PRECACHED_TEAM_STATS = {};

function normTeamKey(str) {
  if (!str) return '';
  return String(str).toLowerCase()
    .replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g').replace(/[öÖ]/g, 'o')
    .replace(/[üÜ]/g, 'u').replace(/[çÇ]/g, 'c').replace(/[ıİ]/g, 'i')
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function findPrecachedTeamStat(name) {
  if (!name || !PRECACHED_TEAM_STATS) return null;
  if (PRECACHED_TEAM_STATS[name]) return PRECACHED_TEAM_STATS[name];
  var nk = normTeamKey(name);
  for (var k in PRECACHED_TEAM_STATS) {
    var t = PRECACHED_TEAM_STATS[k];
    if (!t) continue;
    if (normTeamKey(t.team_name || k) === nk) return t;
    if (t.aliases && Array.isArray(t.aliases)) {
      for (var i = 0; i < t.aliases.length; i++) {
        if (normTeamKey(t.aliases[i]) === nk) return t;
      }
    }
  }
  return null;
}

function initPrecachedStats() {
  // 1. Maç önbelleğini çek
  fetch('data/match-stats.json?t=' + Date.now(), { cache: 'no-store' }).then(function(r) {
    return r.ok ? r.json() : {};
  }).then(function(data) {
    if (data && typeof data === 'object' && Object.keys(data).length > 0) {
      PRECACHED_MATCH_STATS = data;
    }
  }).catch(function() {});

  // 2. Takım önbelleğini çek (team-stats.json)
  fetch('data/team-stats.json?t=' + Date.now(), { cache: 'no-store' }).then(function(r) {
    return r.ok ? r.json() : {};
  }).then(function(data) {
    if (data && typeof data === 'object' && Object.keys(data).length > 0) {
      PRECACHED_TEAM_STATS = data;
    }
  }).catch(function() {});

  // 3. Supabase 'team_stats' tablosundan canlı çek
  if (typeof sbFetch === 'function') {
    sbFetch('team_stats?select=*').then(function(rows) {
      if (rows && Array.isArray(rows) && rows.length > 0) {
        rows.forEach(function(row) {
          if (row.team_name) PRECACHED_TEAM_STATS[row.team_name] = row;
          if (row.aliases && Array.isArray(row.aliases)) {
            row.aliases.forEach(function(a) { PRECACHED_TEAM_STATS[a] = row; });
          }
        });
      }
    }).catch(function() {});
  }
}
initPrecachedStats();

function generateDynamicStats(e, home, away, league, homePct, drawPct, awayPct) {
  return {
    ok: true,
    source: 'Oran Dağılımı',
    noRealForm: true,
    home: {
      name: home,
      form: [],
      gfTot: 0, gaTot: 0,
      gfAvg: '0.0', gaAvg: '0.0',
      missing: []
    },
    away: {
      name: away,
      form: [],
      gfTot: 0, gaTot: 0,
      gfAvg: '0.0', gaAvg: '0.0',
      missing: []
    },
    homePct: homePct, drawPct: drawPct, awayPct: awayPct, league: league
  };
}

function fetchLiveMatchStats(e) {
  if (!e) return Promise.resolve({ ok: false });
  var home = e.hn || 'Ev Sahibi';
  var away = e.an || 'Deplasman';
  var league = allowedLeagueLabel(e.ci);

  var homePct = 50, drawPct = 25, awayPct = 25;
  if (e.pp != null) {
    homePct = Math.min(85, Math.max(15, Math.round(Number(e.pp))));
    awayPct = Math.round((100 - homePct) * 0.55);
    drawPct = 100 - homePct - awayPct;
  } else if (e.ms && e.ms.o && e.ms.o.length === 3) {
    var o1 = e.ms.o[0].odd || 2.0, oX = e.ms.o[1].odd || 3.2, o2 = e.ms.o[2].odd || 3.5;
    var inv1 = 1 / o1, invX = 1 / oX, inv2 = 1 / o2;
    var sum = inv1 + invX + inv2;
    homePct = Math.round((inv1 / sum) * 100);
    drawPct = Math.round((invX / sum) * 100);
    awayPct = 100 - homePct - drawPct;
  }

  function getFromPrecached() {
    // 1. ÖNCELİK: Supabase ve team-stats.json veritabanı (26/27 sezonu doğrulanmış takım verisi)
    var hTeam = findPrecachedTeamStat(home);
    var aTeam = findPrecachedTeamStat(away);
    if (hTeam || aTeam) {
      var hRaw = hTeam && hTeam.raw_data ? hTeam.raw_data : {};
      var aRaw = aTeam && aTeam.raw_data ? aTeam.raw_data : {};
      return {
        ok: true,
        source: 'SofaScore Takım İstatistiği',
        home: {
          name: home,
          form: (hTeam && hTeam.form && hTeam.form.length) ? hTeam.form : [],
          played: (hTeam && hTeam.played != null) ? hTeam.played : 0,
          gfTot: (hTeam && hTeam.gf_tot != null) ? hTeam.gf_tot : 0,
          gaTot: (hTeam && hTeam.ga_tot != null) ? hTeam.ga_tot : 0,
          gfAvg: (hTeam && hTeam.gf_avg != null) ? String(hTeam.gf_avg) : '0.0',
          gaAvg: (hTeam && hTeam.ga_avg != null) ? String(hTeam.ga_avg) : '0.0',
          over25Rate: (hTeam && hTeam.over25_rate != null) ? hTeam.over25_rate : 50,
          bttsRate: (hTeam && hTeam.btts_rate != null) ? hTeam.btts_rate : 50,
          cleanSheetRate: (hTeam && hTeam.clean_sheet_rate != null) ? hTeam.clean_sheet_rate : 0,
          position: hRaw.position || null,
          points: hRaw.points != null ? hRaw.points : null,
          missing: (hTeam && hTeam.missing) || []
        },
        away: {
          name: away,
          form: (aTeam && aTeam.form && aTeam.form.length) ? aTeam.form : [],
          played: (aTeam && aTeam.played != null) ? aTeam.played : 0,
          gfTot: (aTeam && aTeam.gf_tot != null) ? aTeam.gf_tot : 0,
          gaTot: (aTeam && aTeam.ga_tot != null) ? aTeam.ga_tot : 0,
          gfAvg: (aTeam && aTeam.gf_avg != null) ? String(aTeam.gf_avg) : '0.0',
          gaAvg: (aTeam && aTeam.ga_avg != null) ? String(aTeam.ga_avg) : '0.0',
          over25Rate: (aTeam && aTeam.over25_rate != null) ? aTeam.over25_rate : 50,
          bttsRate: (aTeam && aTeam.btts_rate != null) ? aTeam.btts_rate : 50,
          cleanSheetRate: (aTeam && aTeam.clean_sheet_rate != null) ? aTeam.clean_sheet_rate : 0,
          position: aRaw.position || null,
          points: aRaw.points != null ? aRaw.points : null,
          missing: (aTeam && aTeam.missing) || []
        },
        homePct: homePct, drawPct: drawPct, awayPct: awayPct, league: league
      };
    }

    // 2. İkincil: Eğer takım veritabanında yoksa doğrudan ID eşleşmesi olan maç önbelleği
    if (PRECACHED_MATCH_STATS && Object.keys(PRECACHED_MATCH_STATS).length) {
      var direct = PRECACHED_MATCH_STATS[e.i] || PRECACHED_MATCH_STATS[String(e.i)];
      if (direct && direct.home && direct.away) {
        var pre = JSON.parse(JSON.stringify(direct));
        pre.homePct = homePct; pre.drawPct = drawPct; pre.awayPct = awayPct; pre.ok = true;
        return pre;
      }
    }

    return null;
  }

  var existing = getFromPrecached();
  if (existing) return Promise.resolve(existing);

  return Promise.resolve(generateDynamicStats(e, home, away, league, homePct, drawPct, awayPct));
}

function teamFormBlockHtml(data) {
  if (!data || !data.ok) return '';
  
  function renderFormPills(form) {
    if (!form || !form.length) return '<span style="color:#788db3;font-size:11px;">Veri yok</span>';
    // Kullanıcı tercihi: Eski maçlar solda, EN SON OYNANAN MAÇ EN SAĞDA
    var list = form.slice().reverse();
    return list.map(function(item, idx) {
      var isLatest = (idx === list.length - 1);
      var res = item.res || 'D';
      var bg = res === 'W' ? '#3dd68c' : (res === 'D' ? '#ffb92e' : '#ff4d4d');
      var label = res === 'W' ? 'G' : (res === 'D' ? 'B' : 'M');
      var where = item.isHome === false ? ' (D)' : (item.isHome === true ? ' (E)' : '');
      var title = (isLatest ? '⭐ EN SON MAÇ: ' : '') + (item.opp ? item.opp + where + ': ' : '') + (item.score ? item.score : '') + (item.date ? ' (' + item.date + ')' : '');
      var scoreTxt = item.score ? '<span style="font-size:9px;font-weight:800;opacity:0.9;margin-left:3px;">' + esc(item.score) + '</span>' : '';
      var latestStyle = isLatest ? 'border:1.5px solid #ffffff;box-shadow:0 0 8px rgba(255,255,255,0.7);' : 'border:1px solid transparent;';
      return '<span title="' + esc(title) + '" style="display:inline-flex;align-items:center;background:' + bg + ';color:#070d1a;-webkit-text-fill-color:#070d1a;font-weight:900;font-size:11px;padding:2.5px 6px;border-radius:5px;cursor:help;white-space:nowrap;' + latestStyle + '">' + (isLatest ? '⭐ ' : '') + label + scoreTxt + '</span>';
    }).join('');
  }

  function renderMissingList(list) {
    if (!list || !list.length) {
      return '<span style="color:#3dd68c;-webkit-text-fill-color:#3dd68c;font-size:11px;font-weight:600;">✓ Eksik oyuncu yok</span>';
    }
    return list.slice(0, 4).map(function(name) {
      return '<span style="background:rgba(255,77,77,0.15);border:1px solid rgba(255,77,77,0.3);color:#ff7a7a;-webkit-text-fill-color:#ff7a7a;font-size:10.5px;padding:2px 6px;border-radius:4px;display:inline-block;margin:2px 3px 2px 0;">🚑 ' + esc(name) + '</span>';
    }).join('') + (list.length > 4 ? '<span style="color:#a8b8db;font-size:10px;"> +' + (list.length - 4) + '</span>' : '');
  }

  var hRankBadge = (data.home && data.home.position)
    ? '<span style="background:rgba(255,185,46,0.15);color:#ffb92e;-webkit-text-fill-color:#ffb92e;font-size:10.5px;padding:2px 6px;border-radius:4px;border:1px solid rgba(255,185,46,0.3);font-weight:700;">' + data.home.position + '. Sıra (' + (data.home.points != null ? data.home.points + ' Puan' : '') + ')</span>'
    : '';

  var aRankBadge = (data.away && data.away.position)
    ? '<span style="background:rgba(0,225,255,0.15);color:#00e1ff;-webkit-text-fill-color:#00e1ff;font-size:10.5px;padding:2px 6px;border-radius:4px;border:1px solid rgba(0,225,255,0.3);font-weight:700;">' + data.away.position + '. Sıra (' + (data.away.points != null ? data.away.points + ' Puan' : '') + ')</span>'
    : '';

  return '<div class="team-form-dashboard" style="background:#0c1736;border:1px solid #ff7a1a;border-radius:14px;padding:14px;margin-bottom:14px;box-shadow:0 8px 24px rgba(0,0,0,0.35);">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">' +
      '<div style="font-size:11.5px;font-weight:800;color:#ffb92e;-webkit-text-fill-color:#ffb92e;text-transform:uppercase;letter-spacing:0.5px;">📈 Takım Form Durumları &amp; İstatistikler</div>' +
      '<div style="font-size:9.5px;color:#3dd68c;-webkit-text-fill-color:#3dd68c;background:rgba(61,214,140,0.1);padding:2px 6px;border-radius:4px;border:1px solid rgba(61,214,140,0.25);">' + (data.noRealForm ? '⚡ İddaa Dağılımı' : '⚡ Sofascore Verisi') + '</div>' +
    '</div>' +

    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
      '<div style="font-size:11px;font-weight:800;color:#ffb92e;-webkit-text-fill-color:#ffb92e;text-transform:uppercase;letter-spacing:0.5px;">📈 Son Maçlar (Form &amp; Skorlar)</div>' +
      '<div style="font-size:10px;color:#a8b8db;font-weight:600;">Eski ➔ <span style="color:#3dd68c;font-weight:800;">⭐ En Son Maç (Sağda)</span></div>' +
    '</div>' +
    '<div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px;">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;background:#142347;padding:7px 10px;border-radius:8px;border:1px solid #25396e;">' +
        '<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:12px;font-weight:700;color:#fff;-webkit-text-fill-color:#fff;">' + esc(data.home.name) + '</span> ' + hRankBadge + '</div>' +
        '<div style="display:flex;gap:4px;">' + renderFormPills(data.home.form) + '</div>' +
      '</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;background:#142347;padding:7px 10px;border-radius:8px;border:1px solid #25396e;">' +
        '<div style="display:flex;align-items:center;gap:6px;"><span style="font-size:12px;font-weight:700;color:#fff;-webkit-text-fill-color:#fff;">' + esc(data.away.name) + '</span> ' + aRankBadge + '</div>' +
        '<div style="display:flex;gap:4px;">' + renderFormPills(data.away.form) + '</div>' +
      '</div>' +
    '</div>' +

    '<div style="font-size:11px;font-weight:800;color:#ffb92e;-webkit-text-fill-color:#ffb92e;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.5px;">⚽ Sezon Gol &amp; Bahis İstatistikleri</div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">' +
      '<div style="background:#142347;padding:8px 10px;border-radius:8px;border:1px solid #25396e;font-size:11px;color:#d8e3f8;-webkit-text-fill-color:#d8e3f8;">' +
        '<div style="color:#ff7a1a;-webkit-text-fill-color:#ff7a1a;font-weight:800;margin-bottom:4px;">🏠 ' + esc(data.home.name) + ' (' + (data.home.played || 0) + ' Maç)</div>' +
        '<div>Gol: <b>' + data.home.gfTot + '</b> atılan, <b>' + data.home.gaTot + '</b> yenilen</div>' +
        '<div>Ort: <b>' + data.home.gfAvg + '</b> atılan / <b>' + data.home.gaAvg + '</b> yenilen</div>' +
        '<div style="margin-top:4px;font-size:10.5px;color:#a8b8db;">2.5 Üst: <b style="color:#3dd68c">%' + (data.home.over25Rate || 50) + '</b> | KG Var: <b style="color:#ffb92e">%' + (data.home.bttsRate || 50) + '</b></div>' +
      '</div>' +
      '<div style="background:#142347;padding:8px 10px;border-radius:8px;border:1px solid #25396e;font-size:11px;color:#d8e3f8;-webkit-text-fill-color:#d8e3f8;">' +
        '<div style="color:#00e1ff;-webkit-text-fill-color:#00e1ff;font-weight:800;margin-bottom:4px;">✈️ ' + esc(data.away.name) + ' (' + (data.away.played || 0) + ' Maç)</div>' +
        '<div>Gol: <b>' + data.away.gfTot + '</b> atılan, <b>' + data.away.gaTot + '</b> yenilen</div>' +
        '<div>Ort: <b>' + data.away.gfAvg + '</b> atılan / <b>' + data.away.gaAvg + '</b> yenilen</div>' +
        '<div style="margin-top:4px;font-size:10.5px;color:#a8b8db;">2.5 Üst: <b style="color:#3dd68c">%' + (data.away.over25Rate || 50) + '</b> | KG Var: <b style="color:#ffb92e">%' + (data.away.bttsRate || 50) + '</b></div>' +
      '</div>' +
    '</div>' +

    '<div style="font-size:11px;font-weight:800;color:#ffb92e;-webkit-text-fill-color:#ffb92e;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.5px;">🚑 Sakat ve Cezalılar</div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '<div style="background:#142347;padding:8px 10px;border-radius:8px;border:1px solid #25396e;font-size:11px;">' +
        '<div style="color:#ff7a1a;-webkit-text-fill-color:#ff7a1a;font-weight:800;margin-bottom:4px;">🏠 ' + esc(data.home.name) + '</div>' +
        renderMissingList(data.home.missing) +
      '</div>' +
      '<div style="background:#142347;padding:8px 10px;border-radius:8px;border:1px solid #25396e;font-size:11px;">' +
        '<div style="color:#00e1ff;-webkit-text-fill-color:#00e1ff;font-weight:800;margin-bottom:4px;">✈️ ' + esc(data.away.name) + '</div>' +
        renderMissingList(data.away.missing) +
      '</div>' +
    '</div>' +
  '</div>';
}
var MKT_SECTIONS=[
  {id:'popular',name:'Popüler Bahisler',icon:'⭐'},
  {id:'goals',name:'Alt / Üst & Goller',icon:'↕️'},
  {id:'score',name:'Skor Bahisleri',icon:'🎯'},
  {id:'combo',name:'Kombo Bahisler',icon:'⚡'},
  {id:'half',name:'İlk Yarı / İkinci Yarı',icon:'⏱️'},
  {id:'corner',name:'Korner Bahisleri',icon:'🚩'},
  {id:'cards',name:'Kart & Özel',icon:'🟨'},
  {id:'player',name:'Oyuncu Bahisleri',icon:'🏃'},
  {id:'handicap',name:'Handikap',icon:'🛡️'},
  {id:'other',name:'Diğer Betler',icon:'📋'}
];

function getMarketCategory(m){
  var label=(mktLabel(m)||'').toLocaleLowerCase('tr');

  // 1. Oyuncu Bahisleri
  if(/oyuncu|gol atar|ilk gol[üu]|son gol[üu]|asist|şut|sut|faul|kaleci|kendi kalesine|kırmızı kart görür|sarı kart görür/.test(label)){
    return 'player';
  }
  // 2. Korner Bahisleri
  if(/korner|köşe|kose/.test(label)){
    return 'corner';
  }
  // 3. Kart & Özel Bahisler
  if(/kart|penaltı|penalti|uzatma|var incelemesi|ofsayt/.test(label)){
    return 'cards';
  }
  // 4. Skor Bahisleri
  if(/skor|doğru skor|dogru skor|maç skoru|mac skoru|ilk yarı skoru|iy skoru/.test(label)){
    return 'score';
  }
  // 5. Kombo Bahisler
  if(/\bve\b|\bile\b|\/.*maç sonucu|\/.*ms|\biy\s*\/\s*ms\b|ilk yarı\s*\/\s*maç sonucu/.test(label)){
    return 'combo';
  }
  // 6. Handikap
  if(/handikap|hnd|asya handikap/.test(label)){
    return 'handicap';
  }
  // 7. İlk Yarı / İkinci Yarı
  if(/(1\.?\s*yarı|2\.?\s*yarı|ilk yarı|ikinci yarı|\biy\b).*(sonucu|çifte|cifte|karşılıklı|karsilikli|gol var|tek\/çift)|hangi yarıda/.test(label)){
    return 'half';
  }
  // 8. Popüler / Ana Bahisler
  if(
    label==='maç sonucu'||label==='ms'||/^maç sonucu$/i.test(label)||
    label==='çifte şans'||label==='cifte sans'||
    /karşılıklı gol\s*(var\/yok)?|^kg$/i.test(label)||
    /beraberlikte iade/i.test(label)
  ){
    return 'popular';
  }
  // 9. Alt / Üst & Goller
  if(/alt\s*\/\s*üst|alt\/üst|\balt\b|\büst\b|toplam gol|gol sayısı|gol aralığı|tek\/çift|gol yemeden|yemez/.test(label)){
    return 'goals';
  }
  // 10. Geri kalan yarı kontrolleri
  if(/(1\.?\s*yarı|2\.?\s*yarı|ilk yarı|ikinci yarı|\biy\b)/.test(label)){
    return 'half';
  }

  return 'other';
}

function openDetail(evId,proposeMode){
  var modal=document.getElementById('modal'),box=document.getElementById('modalBox');
  modal.classList.add('open');
  modal.classList.add('fullscreen');
  box.classList.add('fullscreen');
  box.innerHTML='<div class="modal-shell detail-modal-shell"><div class="modal-head"><div class="modal-head-text"><h3>Betler</h3><p class="modal-sub">Yükleniyor…</p></div>'+
    '<button type="button" class="modal-x" id="mX" aria-label="Kapat"><ion-icon name="close-outline"></ion-icon></button></div>'+
    '<div class="modal-body" style="text-align:center;padding:28px"><span class="spin"></span></div></div>';
  var mx0=document.getElementById('mX');if(mx0)mx0.onclick=closeDetailModal;
  fetchEventDetailClient(evId).then(function(e){
    function bindClose(){
      var x=document.getElementById('mX'),c=document.getElementById('mClose');
      if(x)x.onclick=closeDetailModal;
      if(c)c.onclick=closeDetailModal;
    }
    var isSpecE=!!e&&!!e.n&&!e.hn;
    var title=e?(isSpecE?e.n:(e.hn+' – '+e.an)):'Maç';
    var when=e&&e.d?(new Date(e.d*1000).toLocaleDateString('tr-TR',{day:'2-digit',month:'long'})+
      '  ·  '+new Date(e.d*1000).toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})):'';
    var sub=when+(isSpecE?' · ⏳ Uzun vadeli':'')+
      (proposeMode?' · <b>⚡ Hızlı öneri: orana tıkla</b>':'');
    var leagueLabel=e?allowedLeagueLabel(e.ci):'';
    var hasMkts=e&&(e.m||[]).length;
    var mktHtml='';
    if(hasMkts){
      var secMap={};
      MKT_SECTIONS.forEach(function(s){secMap[s.id]=[];});
      (e.m||[]).forEach(function(m){
        var cat=getMarketCategory(m);
        if(!secMap[cat])cat='other';
        secMap[cat].push(m);
      });
      var activeSections=MKT_SECTIONS.filter(function(s){return secMap[s.id]&&secMap[s.id].length>0;});

      var secHtml=activeSections.map(function(s){
        var mkts=secMap[s.id];

        var mktsHtml=mkts.map(function(m){
          var sortedOdds=(m.o||[]).slice().sort(function(a,b){
            var oa=(a.odd!=null&&!isNaN(a.odd))?Number(a.odd):999;
            var ob=(b.odd!=null&&!isNaN(b.odd))?Number(b.odd):999;
            return oa-ob||(Number(a.no)||0)-(Number(b.no)||0);
          });
          return '<div class="mktgrp"><h4>'+esc(mktLabel(m))+'</h4><div class="row">'+
            sortedOdds.map(function(o){return '<button type="button" class="oddbtn'+(isSelected(e.i,m.i,o.no)?' sel':'')+'" data-mkt="'+m.i+'" data-no="'+o.no+'"><small>'+esc(formatPickName(o.n,m.sov))+'</small><b>'+fmtOdd(o.odd)+'</b></button>';}).join('')+
          '</div></div>';
        }).join('');

        return '<div class="mkt-sec collapsed" data-sec="'+s.id+'">'+
          '<div class="mkt-sec-head">'+
            '<div class="mkt-sec-title-wrap">'+
              '<span class="mkt-sec-icon">'+s.icon+'</span>'+
              '<span class="mkt-sec-title">'+esc(s.name)+'</span>'+
            '</div>'+
            '<span class="mkt-sec-chevron"><ion-icon name="chevron-down-outline"></ion-icon></span>'+
          '</div>'+
          '<div class="mkt-sec-body">'+mktsHtml+'</div>'+
        '</div>';
      }).join('');

      mktHtml='<div class="mkt-toolbar-row">'+
        '<input id="mktSearch" placeholder="Bet ara… (korner, alt/üst, kart, skor)">'+
        '<button type="button" class="mkt-toggle-all-btn" id="btnToggleAllMkts">Tümünü Aç</button>'+
      '</div>'+secHtml;
    } else {
      mktHtml='<p class="muted">Betler henüz açılmamış.</p>';
    }
    box.innerHTML='<div class="modal-shell detail-modal-shell">'+
      '<div class="modal-head"><div class="modal-head-text">'+
        '<h3>'+esc(title)+'</h3><p class="modal-sub">'+sub+'</p>'+
        '<div class="modal-stats-bar" id="statsBarWrap">'+
          '<button type="button" class="btn" id="btnStatsToggle">İstatistik</button>'+
        '</div>'+
      '</div>'+
      '<button type="button" class="modal-x" id="mX" aria-label="Kapat"><ion-icon name="close-outline"></ion-icon></button></div>'+
      '<div class="modal-body">'+
        '<div id="teamFormSlot" class="collapsed"></div>'+
        mktHtml+
      '</div>'+
      '<div class="modal-foot"><button type="button" class="btn primary" id="mClose">Tamam</button></div>'+
    '</div>';
    if(hasMkts){
      box.querySelectorAll('.oddbtn').forEach(function(b){b.onclick=function(){
        var m=e.m.filter(function(x){return x.i===Number(b.dataset.mkt);})[0];
        var o=m.o.filter(function(x){return x.no===Number(b.dataset.no);})[0];
        if(proposeMode){
          if(!isSpecE&&e.d&&e.d*1000<=Date.now()){toast('Maç başlamış — önerilemez');return;}
          var mName=isSpecE?e.n:(e.hn+' – '+e.an);
          var pr={id:uid(),date:todayStr(),by:ME.name,createdAt:Date.now(),votes:[ME.name],
            match:mName,league:leagueLabel,
            ko:isSpecE?null:e.d,cls:isSpecE?'uzun':null,
            market:mktLabel(m),pick:formatPickName(o.n,m.sov),odd:o.odd,eventId:e.i,mktI:m.i,no:o.no};
          var exist=findSameProposal(pr);
          if(exist){
            if(exist.by===ME.name||(exist.also||[]).indexOf(ME.name)>=0){
              toast('Bu seçim zaten önerilerinde mevcut');
            }else{
              toast('Bu bahis zaten '+exist.by+' tarafından önerilmiş! Oy vererek destekleyebilirsin.');
            }
            return;
          }
          if(!assertCanProposeItem(pr))return;
          if(b.dataset.busy==='1')return;
          b.dataset.busy='1';
          mutate('addProposal',pr).then(function(b2){
            toast('Önerilere eklendi');
            closeDetailModal();
          }).catch(function(){
            toast('Paylaşım başarısız — tekrar dene');
          }).then(function(){b.dataset.busy='0';});
          return;
        }
        if(togglePick(e,m,o)){b.classList.toggle('sel');}
      };});

      box.querySelectorAll('.mkt-sec-head').forEach(function(head){
        head.onclick=function(){
          var sec=head.closest('.mkt-sec');
          if(sec)sec.classList.toggle('collapsed');
          updateToggleAllBtn();
        };
      });

      function updateToggleAllBtn(){
        var btn=box.querySelector('#btnToggleAllMkts');
        if(!btn)return;
        var secsArr=[].slice.call(box.querySelectorAll('.mkt-sec'));
        var allCollapsed=secsArr.length>0&&secsArr.every(function(s){return s.classList.contains('collapsed');});
        btn.textContent=allCollapsed?'Tümünü Aç':'Tümünü Kapat';
      }

      var btnToggleAll=box.querySelector('#btnToggleAllMkts');
      if(btnToggleAll){
        btnToggleAll.onclick=function(){
          var secsArr=[].slice.call(box.querySelectorAll('.mkt-sec'));
          var allCollapsed=secsArr.length>0&&secsArr.every(function(s){return s.classList.contains('collapsed');});
          secsArr.forEach(function(s){
            if(allCollapsed)s.classList.remove('collapsed');
            else s.classList.add('collapsed');
          });
          btnToggleAll.textContent=allCollapsed?'Tümünü Kapat':'Tümünü Aç';
        };
        updateToggleAllBtn();
      }

      var si=document.getElementById('mktSearch');
      if(si)si.oninput=function(){
        var q=si.value.trim().toLocaleLowerCase('tr');
        box.querySelectorAll('.mkt-sec').forEach(function(sec){
          var grps=sec.querySelectorAll('.mktgrp');
          var anyMatch=false;
          grps.forEach(function(g){
            var match=!q||g.textContent.toLocaleLowerCase('tr').indexOf(q)>=0;
            g.style.display=match?'':'none';
            if(match)anyMatch=true;
          });
          if(!q){
            sec.style.display='';
          } else {
            sec.style.display=anyMatch?'':'none';
            if(anyMatch)sec.classList.remove('collapsed');
          }
        });
        updateToggleAllBtn();
      };
    }
    bindClose();
    var statsBar=document.getElementById('statsBarWrap');
    var statsBtn=document.getElementById('btnStatsToggle');
    var cachedForm=null;
    function hideStatsUi(){
      if(statsBar)statsBar.classList.remove('show');
      var slot=document.getElementById('teamFormSlot');
      if(slot){slot.classList.add('collapsed');slot.innerHTML='';}
    }
    function showStatsPanel(){
      var slot=document.getElementById('teamFormSlot');
      if(!slot||!cachedForm)return;
      slot.innerHTML=teamFormBlockHtml(cachedForm);
      slot.classList.remove('collapsed');
      if(statsBtn)statsBtn.classList.add('primary');
    }
    function hideStatsPanel(){
      var slot=document.getElementById('teamFormSlot');
      if(slot)slot.classList.add('collapsed');
      if(statsBtn)statsBtn.classList.remove('primary');
    }
    if(statsBtn)statsBtn.onclick=function(){
      var slot=document.getElementById('teamFormSlot');
      if(slot&&!slot.classList.contains('collapsed'))hideStatsPanel();
      else showStatsPanel();
    };
    if(!isSpecE&&e&&e.hn&&e.an){
      fetchLiveMatchStats(e).then(function(data){
        cachedForm=data;
        if(statsBar)statsBar.classList.add('show');
        showStatsPanel();
      }).catch(hideStatsUi);
    }else{
      hideStatsUi();
    }
  }).catch(function(){
    box.innerHTML='<div class="modal-shell detail-modal-shell"><div class="modal-head"><div class="modal-head-text"><h3>Betler</h3><p class="modal-sub">Hata</p></div>'+
      '<button type="button" class="modal-x" id="mX" aria-label="Kapat"><ion-icon name="close-outline"></ion-icon></button></div>'+
      '<div class="modal-body"><p class="muted">Betler çekilemedi.</p></div>'+
      '<div class="modal-foot"><button type="button" class="btn primary" id="mClose">Tamam</button></div></div>';
    var x=document.getElementById('mX'),c=document.getElementById('mClose');
    if(x)x.onclick=closeDetailModal;if(c)c.onclick=closeDetailModal;
  });
}
document.getElementById('modal').onclick=function(ev){if(ev.target.id==='modal')closeDetailModal();};

function formatCommentTime(ts){
  if(!ts)return '';
  var d=new Date(ts);
  if(isNaN(d.getTime()))return '';
  var now=new Date();
  var pad=function(n){return n<10?'0'+n:''+n;};
  var timeStr=pad(d.getHours())+':'+pad(d.getMinutes());
  if(d.toDateString()===now.toDateString())return timeStr;
  var yesterday=new Date(now);
  yesterday.setDate(yesterday.getDate()-1);
  if(d.toDateString()===yesterday.toDateString())return 'Dün '+timeStr;
  return pad(d.getDate())+'.'+pad(d.getMonth()+1)+' '+timeStr;
}

function openProposalComment(p){
  if(!p)return;
  var modal=document.getElementById('modal'),box=document.getElementById('modalBox');
  if(!modal||!box)return;
  modal.classList.remove('fullscreen');
  box.classList.remove('fullscreen');

  var getCmts=(typeof window.getProposalComments==='function')
    ? window.getProposalComments
    : (typeof getProposalComments==='function'?getProposalComments:function(){return [];});
  var cmts=getCmts(p).slice();

  var who=[p.by].concat(p.also||[]).filter(Boolean).join(', ');
  var meta=esc(p.market)+': <b>'+esc(p.pick)+'</b> · @'+fmtOdd(p.odd)+(who?' · '+esc(who):'');

  function renderThreadHtml(list){
    if(!list||!list.length){
      return '<div class="cs-empty"><ion-icon name="chatbubbles-outline"></ion-icon><p>Henüz yorum yapılmamış.<br>İlk yorumu sen ekle!</p></div>';
    }
    return list.map(function(c){
      var isMine=!!(ME&&ME.name&&c.by===ME.name);
      var isProposer=(c.by&&(c.by===p.by||(p.also&&p.also.indexOf(c.by)>=0)));
      var time=formatCommentTime(c.at);
      return '<div class="comment-item'+(isMine?' mine':'')+'" data-cid="'+esc(c.id||'')+'">'+
        '<div class="comment-header">'+
          '<span class="comment-author">'+esc(c.by||'Üye')+'</span>'+
          (isProposer?'<span class="badge-proposer">Öneren</span>':'')+
          (time?'<span class="comment-time">'+esc(time)+'</span>':'')+
          (isMine?'<button type="button" class="btn-del-cmt" data-cid="'+esc(c.id||'')+'" title="Yorumu sil"><ion-icon name="trash-outline"></ion-icon></button>':'')+
        '</div>'+
        '<div class="comment-text">'+esc(c.text||'')+'</div>'+
      '</div>';
    }).join('');
  }

  box.innerHTML='<div class="modal-shell comment-sheet">'+
    '<div class="modal-head"><div class="modal-head-text">'+
      '<h3 id="propCommentHeadTitle">Yorumlar ('+cmts.length+')</h3>'+
      '<p class="modal-sub">Grup tartışması & değerlendirme</p>'+
    '</div>'+
    '<button type="button" class="modal-x" id="mX" aria-label="Kapat"><ion-icon name="close-outline"></ion-icon></button></div>'+
    '<div class="modal-body" style="display:flex;flex-direction:column;min-height:0;flex:1;">'+
      '<div class="cs-info-card">'+
        '<p class="cs-match">'+esc(p.match)+'</p>'+
        '<p class="cs-meta">'+meta+'</p>'+
      '</div>'+
      '<div class="comment-thread" id="propCommentList">'+
        renderThreadHtml(cmts)+
      '</div>'+
    '</div>'+
    '<div class="modal-foot comment-foot">'+
      '<form id="propCommentForm" class="comment-input-bar">'+
        '<input type="text" id="propCommentInput" maxlength="280" placeholder="Yorum yaz (Enter ile gönder)…" autocomplete="off" />'+
        '<button type="submit" class="btn primary btn-send-cmt" id="btnSendComment" title="Gönder">'+
          '<ion-icon name="paper-plane"></ion-icon>'+
        '</button>'+
      '</form>'+
    '</div>'+
  '</div>';

  modal.classList.add('open');

  var close=function(){closeDetailModal();};
  var x=document.getElementById('mX');
  if(x)x.onclick=close;

  var threadEl=document.getElementById('propCommentList');
  if(threadEl)threadEl.scrollTop=threadEl.scrollHeight;

  function bindDelBtns(){
    var listEl=document.getElementById('propCommentList');
    if(!listEl)return;
    listEl.querySelectorAll('.btn-del-cmt').forEach(function(btn){
      btn.onclick=function(ev){
        if(ev){ev.preventDefault();ev.stopPropagation();}
        var cid=this.getAttribute('data-cid');
        if(!cid)return;
        cmts=cmts.filter(function(c){return String(c.id)!==String(cid);});
        saveAndSync();
        toast('Yorum silindi');
      };
    });
  }

  function saveAndSync(){
    var serialized=cmts.length?JSON.stringify(cmts):'';
    p.comment=serialized;
    if(typeof S!=='undefined'&&S.proposals){
      var target=S.proposals.find(function(x){return String(x.id)===String(p.id);});
      if(target)target.comment=serialized;
    }
    if(typeof renderProps==='function'){
      try{renderProps();}catch(e){}
    }
    var headTitle=document.getElementById('propCommentHeadTitle');
    if(headTitle)headTitle.textContent='Yorumlar ('+cmts.length+')';

    var listEl=document.getElementById('propCommentList');
    if(listEl){
      listEl.innerHTML=renderThreadHtml(cmts);
      bindDelBtns();
      listEl.scrollTop=listEl.scrollHeight;
    }

    if(typeof mutate==='function'){
      mutate('setProposalComment',{id:p.id,comment:serialized}).catch(function(err){
        console.error('[CLASURA] setProposalComment error:',err);
        toast('Yorum kaydedilemedi!');
      });
    }
  }

  bindDelBtns();

  var form=document.getElementById('propCommentForm');
  if(form){
    form.onsubmit=function(ev){
      if(ev)ev.preventDefault();
      var inp=document.getElementById('propCommentInput');
      var val=inp?String(inp.value||'').trim():'';
      if(!val)return;
      var newCmt={
        id:'c_'+Date.now()+'_'+Math.random().toString(36).substr(2,5),
        by:(ME&&ME.name)||'Üye',
        text:val,
        at:Date.now()
      };
      cmts.push(newCmt);
      if(inp)inp.value='';
      saveAndSync();
      toast('Yorum eklendi');
    };
  }
}

/* =================== [MODULE: swipe.js] =================== */
"use strict";
/* ============ KAYDIR (Tinder) — bugünün önerileri ============ */
/* Swipe state APP.swipe* objelerinde yaşar — window global değil */
var SWIPE_CLS={
  banko:{k:'banko',t:'Banko',range:'1.35 – 1.59'},
  plase:{k:'plase',t:'Plase',range:'1.60 – 2.25'},
  surpriz:{k:'surpriz',t:'Sürpriz',range:'2.26+'},
  uzun:{k:'uzun',t:'Uzun vadeli',range:'özel'}
};
function swipeClassKey(p){
  if(!p)return null;
  return proposalCategory(p).k;
}
function swipeClassMeta(pOrKey){
  var k=typeof pOrKey==='string'?pOrKey:swipeClassKey(pOrKey);
  return SWIPE_CLS[k]||SWIPE_CLS.surpriz;
}
function swipeTodayList(){
  var day=todayStr();
  return (S.proposals||[]).filter(function(p){
    if(!p||proposalKickoffPassed(p))return false;
    if(matchDayKey(p)!==day)return false;
    if(ME.name&&(p.votes||[]).indexOf(ME.name)>=0)return false;
    if(APP.swipePassed[String(p.id)])return false;
    return true;
  }).sort(comparePropsByOdd);
}
function openSwipeDeck(){
  if(!ME.name){toast('Önce giriş yap');showLogin();return;}
  if(APP.swipeChapterTimer){clearTimeout(APP.swipeChapterTimer);APP.swipeChapterTimer=null;}
  APP.swipePassed={};
  APP.swipeQueue=swipeTodayList();
  APP.swipeIdx=0;
  APP.swipeBusy=false;
  var ov=document.getElementById('swipeOverlay');
  if(!ov)return;
  ov.classList.add('open');
  ov.setAttribute('aria-hidden','false');
  if(!APP.swipeQueue.length){
    renderSwipeDeck();
    return;
  }
  showSwipeChapter(swipeClassKey(APP.swipeQueue[0]),function(){
    renderSwipeDeck();
  });
}
function closeSwipeDeck(){
  if(APP.swipeChapterTimer){clearTimeout(APP.swipeChapterTimer);APP.swipeChapterTimer=null;}
  if(APP.swipeCardCleanup){APP.swipeCardCleanup();APP.swipeCardCleanup=null;}
  var ov=document.getElementById('swipeOverlay');
  if(ov){ov.classList.remove('open');ov.setAttribute('aria-hidden','true');}
  APP.swipeBusy=false;
  renderProps();
}
function showSwipeChapter(classKey,done){
  if(APP.swipeCardCleanup){APP.swipeCardCleanup();APP.swipeCardCleanup=null;}
  var stage=document.getElementById('swipeStage');
  var prog=document.getElementById('swipeProgress');
  var actions=document.getElementById('swipeActions');
  var meta=swipeClassMeta(classKey);
  if(actions)actions.style.display='none';
  if(prog)prog.textContent='Sıradaki grup';
  if(!stage){if(done)done();return;}
  APP.swipeBusy=true;
  stage.innerHTML='<div class="swipe-chapter '+meta.k+'">'+
    '<div class="sch-kicker">Sırada</div>'+
    '<h3 class="sch-title">'+esc(meta.t)+'</h3>'+
    '<p class="sch-range">'+esc(meta.range)+'</p>'+
  '</div>';
  if(APP.swipeChapterTimer)clearTimeout(APP.swipeChapterTimer);
  APP.swipeChapterTimer=setTimeout(function(){
    APP.swipeChapterTimer=null;
    APP.swipeBusy=false;
    if(done)done();
  },950);
}
function renderSwipeDeck(){
  if(APP.swipeCardCleanup){APP.swipeCardCleanup();APP.swipeCardCleanup=null;}
  var stage=document.getElementById('swipeStage');
  var prog=document.getElementById('swipeProgress');
  var actions=document.getElementById('swipeActions');
  if(!stage)return;
  var total=APP.swipeQueue.length;
  var left=Math.max(0,total-APP.swipeIdx);
  if(prog)prog.textContent=left?((APP.swipeIdx+1)+' / '+total):'Bitti';
  if(actions)actions.style.display=left?'flex':'none';
  if(!left){
    stage.innerHTML='<div class="swipe-empty"><p>Bugünün önerileri bitti.<br>Beğendiklerin Öneriler’de 👍 olarak kaldı.</p>'+
      '<button type="button" class="btn primary" id="swipeDoneBtn">Tamam</button></div>';
    var done=document.getElementById('swipeDoneBtn');
    if(done)done.onclick=closeSwipeDeck;
    return;
  }
  var p=APP.swipeQueue[APP.swipeIdx];
  if(!p){closeSwipeDeck();return;}
  var oc=swipeClassMeta(p);
  var when=p.ko?new Date(p.ko*1000).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'';
  var cmts=(typeof window.getProposalComments==='function')?window.getProposalComments(p):(typeof getProposalComments==='function'?getProposalComments(p):[]);
  var latestCmt=cmts.length?cmts[cmts.length-1]:null;
  var cmtPreview=latestCmt?((latestCmt.by?esc(latestCmt.by)+': ':'')+esc(latestCmt.text)):'';
    var curOdd=Number(p.odd)||1;
    var initOdd=Number(p.initialOdd!=null?p.initialOdd:p.initial_odd);
    if(!initOdd||isNaN(initOdd)){if(typeof getStoredInitialOdd==='function')initOdd=getStoredInitialOdd(p.id);}
    if(!initOdd||isNaN(initOdd))initOdd=curOdd;
    var diff=Math.round((curOdd-initOdd)*100)/100;
    var initOddHtml=(Math.abs(diff)>=0.01)
      ?(' <span style="font-size:12px;color:#94a3b8;font-weight:600;margin-left:4px;" title="İlk eklenen oran: @'+fmtOdd(initOdd)+'">(İlk: @'+fmtOdd(initOdd)+(curOdd>initOdd?' ↗':' ↘')+')</span>')
      :'';
    stage.innerHTML='<div class="swipe-card" id="swipeCard">'+
    '<div class="swipe-stamp like">BEĞEN</div><div class="swipe-stamp pass">PAS</div>'+
    '<p class="sc-league">'+esc(p.league||oc.t)+(when?' · '+esc(when):'')+' · '+esc(oc.t)+'</p>'+
    '<h3 class="sc-match">'+esc(p.match)+'</h3>'+
    '<p class="sc-pick">'+esc(p.market)+': <b>'+esc(p.pick)+'</b></p>'+
    (cmtPreview?'<p class="sc-pick" style="font-style:italic;color:#8fa2c7;font-size:12px;">💬 “'+cmtPreview+'”'+(cmts.length>1?' <span style="font-size:10px;background:rgba(255,122,26,0.2);color:#ff9d42;padding:1px 5px;border-radius:6px;">+'+(cmts.length-1)+'</span>':'')+'</p>':'')+
    '<div class="sc-row"><div><div class="sc-odd">@'+fmtOdd(curOdd)+initOddHtml+'</div>'+
      '<div class="sc-meta">'+(when?esc(when)+' · ':'')+[p.by].concat(p.also||[]).map(function(n){return esc(n);}).join(', ')+'</div></div>'+
      '<span class="pill '+oc.k+'">'+oc.t+'</span></div>'+
  '</div>';
  bindSwipeCard(document.getElementById('swipeCard'),p);
}
function bindSwipeCard(card,p){
  if(!card)return;
  var startX=0,startY=0,dx=0,dy=0,dragging=false,locked=false;
  var likeStamp=card.querySelector('.swipe-stamp.like');
  var passStamp=card.querySelector('.swipe-stamp.pass');
  function setPos(x,y,rot,anim){
    card.style.transition=anim?'transform .28s ease, opacity .28s ease':'none';
    card.style.transform='translate(calc(-50% + '+x+'px), calc(-50% + '+y+'px)) rotate('+rot+'deg)';
  }
  function updateStamps(){
    var t=Math.min(1,Math.abs(dx)/110);
    if(likeStamp)likeStamp.style.opacity=dx>30?t:0;
    if(passStamp)passStamp.style.opacity=dx<-30?t:0;
  }
  function onDown(ev){
    if(APP.swipeBusy)return;
    var pt=ev.touches?ev.touches[0]:ev;
    dragging=true;locked=false;dx=0;dy=0;
    startX=pt.clientX;startY=pt.clientY;
  }
  function onMove(ev){
    if(!dragging||APP.swipeBusy)return;
    var pt=ev.touches?ev.touches[0]:ev;
    dx=pt.clientX-startX;dy=pt.clientY-startY;
    if(!locked){
      if(Math.abs(dx)+Math.abs(dy)<8)return;
      locked=Math.abs(dx)>Math.abs(dy);
      if(!locked){dragging=false;return;}
    }
    if(ev.cancelable)ev.preventDefault();
    setPos(dx,dy*0.15,dx/18,false);
    updateStamps();
  }
  function onUp(){
    if(!dragging)return;
    dragging=false;
    if(APP.swipeBusy)return;
    if(dx>110){commitSwipe('like',p,card);return;}
    if(dx<-110){commitSwipe('pass',p,card);return;}
    setPos(0,0,0,true);
    if(likeStamp)likeStamp.style.opacity=0;
    if(passStamp)passStamp.style.opacity=0;
  }
  card.addEventListener('mousedown',onDown);
  card.addEventListener('touchstart',onDown,{passive:true});
  window.addEventListener('mousemove',onMove,{passive:false});
  window.addEventListener('touchmove',onMove,{passive:false});
  window.addEventListener('mouseup',onUp);
  window.addEventListener('touchend',onUp);
  APP.swipeCardCleanup=function(){
    window.removeEventListener('mousemove',onMove);
    window.removeEventListener('touchmove',onMove);
    window.removeEventListener('mouseup',onUp);
    window.removeEventListener('touchend',onUp);
  };
}
function advanceAfterSwipe(fromP){
  APP.swipeIdx++;
  var next=APP.swipeQueue[APP.swipeIdx];
  if(!next){
    APP.swipeBusy=false;
    renderSwipeDeck();
    return;
  }
  var fromK=swipeClassKey(fromP);
  var nextK=swipeClassKey(next);
  if(fromK&&nextK&&fromK!==nextK){
    showSwipeChapter(nextK,function(){
      renderSwipeDeck();
    });
  }else{
    APP.swipeBusy=false;
    renderSwipeDeck();
  }
}
function commitSwipe(kind,p,card){
  if(APP.swipeBusy||!p)return;
  APP.swipeBusy=true;
  if(APP.swipeCardCleanup){APP.swipeCardCleanup();APP.swipeCardCleanup=null;}
  var fly=kind==='like'?520:-520;
  if(card){
    card.style.transition='transform .32s ease, opacity .32s ease';
    card.style.transform='translate(calc(-50% + '+fly+'px), -50%) rotate('+(fly>0?18:-18)+'deg)';
    card.style.opacity='0';
    var st=card.querySelector('.swipe-stamp.'+(kind==='like'?'like':'pass'));
    if(st)st.style.opacity='1';
  }
  if(kind==='like'){
    if((p.votes||[]).indexOf(ME.name)<0){
      voteMutate('toggleVote',{id:p.id,name:ME.name});
    }
  }else{
    APP.swipePassed[String(p.id)]=1;
  }
  setTimeout(function(){
    advanceAfterSwipe(p);
  },280);
}
function swipeDeckAction(kind){
  if(APP.swipeBusy)return;
  var p=APP.swipeQueue[APP.swipeIdx];
  var card=document.getElementById('swipeCard');
  if(!p)return;
  commitSwipe(kind,p,card);
}

(function(){
  var openBtn=document.getElementById('btnSwipeDeck');
  if(openBtn)openBtn.onclick=function(){openSwipeDeck();};
  var closeBtn=document.getElementById('swipeClose');
  if(closeBtn)closeBtn.onclick=closeSwipeDeck;
  var passBtn=document.getElementById('swipePassBtn');
  if(passBtn)passBtn.onclick=function(){swipeDeckAction('pass');};
  var likeBtn=document.getElementById('swipeLikeBtn');
  if(likeBtn)likeBtn.onclick=function(){swipeDeckAction('like');};
})();

/* =================== [MODULE: basket.js] =================== */
"use strict";
/* ============ ÖNERİ TASLAĞI + KUPON SEPETİ (kişisel, telefonda saklanır) ============ */
function draft(){
  if(!APP.draft){APP.draft=Store.get('kk-draft',[]);if(!Array.isArray(APP.draft))APP.draft=[];}
  return APP.draft;
}
function saveDraft(){Store.set('kk-draft',draft());}
function basket(){
  if(APP.basket===null||APP.basket===undefined){
    var loaded=Store.get('kk-basket',null);
    APP.basket=(Array.isArray(loaded)?loaded:[]);
  }
  return APP.basket;
}
function saveBasket(){Store.set('kk-basket',basket());}
function selRowHtml(s){
  var byHtml=selectionProposersText(s);
  return '<div class="selrow" data-id="'+s.id+'">'+
    '<div class="inf"><b>'+esc(s.match)+'</b><small>'+esc(s.market)+': <b>'+esc(s.pick)+'</b>'+(byHtml?' · '+esc(byHtml):'')+(s.ko?' · '+new Date(s.ko*1000).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'')+'</small></div>'+
    '<span class="odd">'+fmtOdd(s.odd)+'</span>'+
    '<button class="btn tiny danger rm">✕</button>'+
    '<input class="sel-cmt" type="text" maxlength="280" placeholder="Yorum (opsiyonel)" value="'+esc(s.comment||'')+'"></div>';
}
function renderBuilder(){
  var el=document.getElementById('builderSels');var sels=draft();
  var dock=document.getElementById('draftDock')||document.querySelector('.draft-dock');
  var dc=document.getElementById('draftCount');
  var oddsHint=document.getElementById('draftOddsHint');
  var toggle=document.getElementById('draftToggle');
  var main=document.getElementById('appMain');
  var onBuild=document.getElementById('tab-build')&&document.getElementById('tab-build').style.display!=='none';
  renderProposeQuota();
  if(!sels.length)APP.draftDockCollapsed=true;
  var collapsed=APP.draftDockCollapsed!==false;
  if(dc)dc.textContent=sels.length?('· '+sels.length):'';
  if(oddsHint){
    if(sels.length){
      var tot=sels.reduce(function(p,s){return p*(Number(s.odd)||1);},1);
      oddsHint.textContent='@'+fmtOdd(tot);
    }else oddsHint.textContent='';
  }
  if(dock){
    dock.classList.toggle('empty',!sels.length);
    dock.classList.toggle('tab-hidden',!onBuild);
    dock.classList.toggle('collapsed',collapsed);
  }
  if(toggle){
    toggle.setAttribute('aria-expanded',collapsed?'false':'true');
  }
  if(main){
    main.classList.toggle('has-draft-pad',!!(sels.length&&onBuild));
    main.classList.toggle('draft-expanded',!!(sels.length&&onBuild&&!collapsed));
  }
  if(!sels.length){el.innerHTML='';return;}
  el.innerHTML=sels.map(selRowHtml).join('');
  el.querySelectorAll('.selrow').forEach(function(row){
    row.querySelector('.rm').onclick=function(){
      APP.draft=draft().filter(function(x){return x.id!==row.dataset.id;});
      saveDraft();renderBuilder();renderMatches();
    };
    var cmt=row.querySelector('.sel-cmt');
    if(cmt){
      cmt.oninput=function(){
        var s=draft().filter(function(x){return x.id===row.dataset.id;})[0];
        if(s){s.comment=cmt.value;saveDraft();}
      };
    }
  });
}
APP.draftDockCollapsed=true;
(function(){
  var toggle=document.getElementById('draftToggle');
  var dock=document.getElementById('draftDock');
  if(!toggle||toggle._draftBound)return;
  toggle._draftBound=true;
  var startY=0,startX=0,dragging=false,moved=false;
  function setCollapsed(next){
    if(!draft().length)return;
    APP.draftDockCollapsed=!!next;
    renderBuilder();
  }
  function onStart(y,x){
    if(!draft().length)return;
    startY=y;startX=x;dragging=true;moved=false;
    if(dock)dock.classList.add('dragging');
  }
  function onMove(y,x){
    if(!dragging)return;
    var dy=startY-y,dx=Math.abs(x-startX);
    if(Math.abs(dy)>8||dx>8)moved=true;
  }
  function onEnd(y){
    if(!dragging)return;
    dragging=false;
    if(dock)dock.classList.remove('dragging');
    if(!draft().length)return;
    var dy=startY-y;
    if(!moved||Math.abs(dy)<28){
      setCollapsed(!APP.draftDockCollapsed);
      return;
    }
    // swipe up (finger moves up → dy>0) expands; swipe down collapses
    if(dy>28)setCollapsed(false);
    else if(dy<-28)setCollapsed(true);
  }
  toggle.addEventListener('touchstart',function(e){
    var t=e.changedTouches[0];if(!t)return;
    onStart(t.clientY,t.clientX);
  },{passive:true});
  toggle.addEventListener('touchmove',function(e){
    var t=e.changedTouches[0];if(!t)return;
    onMove(t.clientY,t.clientX);
  },{passive:true});
  toggle.addEventListener('touchend',function(e){
    var t=e.changedTouches[0];if(!t)return;
    onEnd(t.clientY);
  });
  toggle.addEventListener('mousedown',function(e){
    onStart(e.clientY,e.clientX);
    function move(ev){onMove(ev.clientY,ev.clientX);}
    function up(ev){
      onEnd(ev.clientY);
      window.removeEventListener('mousemove',move);
      window.removeEventListener('mouseup',up);
    }
    window.addEventListener('mousemove',move);
    window.addEventListener('mouseup',up);
  });
})();
document.getElementById('btnClearDraft').onclick=function(){APP.draft=[];APP.draftDockCollapsed=true;saveDraft();renderBuilder();renderMatches();};
function basketSelHtml(s){
  var byTxt=selectionProposersText(s);
  var meta=esc(s.market)+': <b>'+esc(s.pick)+'</b>'+(byTxt?' · '+esc(byTxt):'')+
    (s.ko?' · '+new Date(s.ko*1000).toLocaleString('tr-TR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'');
  var isBanko=!!s.banko;
  return '<div class="bsel '+(isBanko?'is-banko':'')+'" data-id="'+s.id+'">'+
    '<button type="button" class="bsel-banko-btn '+(isBanko?'on':'')+'" data-act="banko" title="Banko Seç (B)">B</button>'+
    '<div class="bsel-main"><b>'+(isBanko?'<span class="banko-tag">B</span>':'')+esc(s.match)+'</b><small>'+meta+'</small></div>'+
    '<div class="bsel-side"><span class="odd">@'+fmtOdd(s.odd)+'</span>'+
    '<button type="button" class="bsel-rm rm" aria-label="Kaldır"><ion-icon name="close-outline"></ion-icon></button></div></div>';
}

if(!APP.basketMode) APP.basketMode='normal';
if(!APP.basketSystemLevels) APP.basketSystemLevels=[];
if(!APP.basketMultiplier) APP.basketMultiplier=1;

function renderBasket(){
  var sels=basket();
  var countEl=document.getElementById('basketCount');
  if(countEl)countEl.textContent=String(sels.length);
  var el=document.getElementById('basketSels');
  if(el){
    if(!sels.length){
      el.innerHTML='<div class="basket-empty"><ion-icon name="add-circle-outline"></ion-icon><p>Sepet boş — önerilerden “Kupona” ile ekle.</p></div>';
    }else{
      el.innerHTML=sels.map(basketSelHtml).join('');
      el.querySelectorAll('.bsel').forEach(function(row){
        var rmBtn=row.querySelector('.rm');
        if(rmBtn){
          rmBtn.onclick=function(){
            APP.basket=basket().filter(function(x){return String(x.id)!==String(row.dataset.id);});
            saveBasket();renderBasket();
          };
        }
        var bBtn=row.querySelector('.bsel-banko-btn');
        if(bBtn){
          bBtn.onclick=function(e){
            e.stopPropagation();
            var target=basket().filter(function(x){return String(x.id)===String(row.dataset.id);})[0];
            if(target){
              target.banko=!target.banko;
              saveBasket();renderBasket();
            }
          };
        }
      });
    }
  }

  var isSys=APP.basketMode==='system';
  var bCard=document.getElementById('basketCard')||document.querySelector('.basket-card');
  if(bCard)bCard.classList.toggle('mode-system',isSys);
  var btnNorm=document.getElementById('btnModeNormal');
  var btnSys=document.getElementById('btnModeSystem');
  if(btnNorm)btnNorm.classList.toggle('on',!isSys);
  if(btnSys)btnSys.classList.toggle('on',isSys);

  var sysBox=document.getElementById('basketSystemBox');
  if(sysBox)sysBox.style.display=isSys?'block':'none';

  var stakeEl=document.getElementById('bStake');
  var bTotalOddsEl=document.getElementById('bTotalOdds');
  var bOddsLabel=document.getElementById('bOddsLabel');
  var bPotentialEl=document.getElementById('bPotential');

  if(isSys){
    var bankos=sels.filter(function(x){return !!x.banko;});
    var nonBankos=sels.filter(function(x){return !x.banko;});
    var N=sels.length, B=bankos.length, M=nonBankos.length;

    var sysLevelsEl=document.getElementById('bSystemLevels');
    var sysHint=document.getElementById('bSysHint');
    var sysColCount=document.getElementById('bSysColCount');
    var sysTotalStake=document.getElementById('bSysTotalStake');
    var multInput=document.getElementById('bSysMultiplier');
    var mult=Math.max(1, parseInt(multInput?multInput.value:1, 10)||1);
    APP.basketMultiplier=mult;

    if(N<2){
      if(sysHint)sysHint.textContent='Sistem için en az 2 maç ekleyin';
      if(sysLevelsEl)sysLevelsEl.innerHTML='<div class="muted" style="padding:4px;font-size:11.5px">En az 2 maç seçilmelidir.</div>';
      if(sysColCount)sysColCount.textContent='0 Kolon';
      if(sysTotalStake)sysTotalStake.textContent='0 TL';
      if(bOddsLabel)bOddsLabel.textContent='Sistem';
      if(bTotalOddsEl)bTotalOddsEl.textContent='–';
      if(bPotentialEl)bPotentialEl.textContent='0 TL';
      return;
    }

    if(B===N){
      if(sysHint)sysHint.textContent='Tüm maçlar banko olamaz (en az 1 normal maç)';
      if(sysLevelsEl)sysLevelsEl.innerHTML='<div class="muted" style="padding:4px;font-size:11.5px">Kombinasyon için en az 1 maç normal kalmalıdır.</div>';
      if(sysColCount)sysColCount.textContent='0 Kolon';
      if(sysTotalStake)sysTotalStake.textContent='0 TL';
      if(bOddsLabel)bOddsLabel.textContent='Sistem';
      if(bTotalOddsEl)bTotalOddsEl.textContent='–';
      if(bPotentialEl)bPotentialEl.textContent='0 TL';
      return;
    }

    // Geçerli sistem seviyeleri: B + 1'den N'ye kadar
    var validLevels=[];
    for(var lvl=Math.max(1, B+1); lvl<=N; lvl++){
      validLevels.push(lvl);
    }

    // Seçili seviyeleri geçerlilerle sınırla
    APP.basketSystemLevels=(APP.basketSystemLevels||[]).filter(function(x){return validLevels.indexOf(x)>=0;});
    if(!APP.basketSystemLevels.length){
      // Varsayılan: N veya (N-1 ve N)
      if(N>B+1 && validLevels.indexOf(N-1)>=0){
        APP.basketSystemLevels=[N-1, N];
      }else{
        APP.basketSystemLevels=[N];
      }
    }

    if(sysHint){
      sysHint.textContent=B>0?(B+' Banko · '+M+' Normal Maç'):'Banko için [B] butonunu kullan';
    }

    if(sysLevelsEl){
      sysLevelsEl.innerHTML=validLevels.map(function(lvl){
        var k=lvl-B;
        var cols=mathChoose(M, k);
        var isOn=APP.basketSystemLevels.indexOf(lvl)>=0;
        return '<button type="button" class="system-level-chip '+(isOn?'on':'')+'" data-lvl="'+lvl+'">'+
          'Sistem '+lvl+'<small style="display:block;font-size:9.5px;font-weight:600;opacity:.85">('+cols+' kol)</small></button>';
      }).join('');

      sysLevelsEl.querySelectorAll('.system-level-chip').forEach(function(btn){
        btn.onclick=function(){
          var l=Number(btn.dataset.lvl);
          var idx=APP.basketSystemLevels.indexOf(l);
          if(idx>=0){
            if(APP.basketSystemLevels.length>1){
              APP.basketSystemLevels.splice(idx,1);
            }else{
              toast('En az bir sistem seviyesi seçili olmalıdır');
              return;
            }
          }else{
            APP.basketSystemLevels.push(l);
          }
          APP.basketSystemLevels.sort(function(a,b){return a-b;});
          renderBasket();
        };
      });
    }

    var totalCols=0;
    APP.basketSystemLevels.forEach(function(lvl){
      totalCols+=mathChoose(M, lvl-B);
    });

    var totalStake=totalCols*mult;
    if(sysColCount)sysColCount.textContent=totalCols+' Kolon';
    if(sysTotalStake)sysTotalStake.textContent=fmtTL(totalStake);
    if(stakeEl)stakeEl.value=totalStake;

    var tempCoupon={
      isSystem:true,
      type:'sistem:'+APP.basketSystemLevels.join(',')+':'+mult,
      stake:totalStake,
      selections:sels,
      system:{levels:APP.basketSystemLevels, multiplier:mult}
    };
    var pot=couponPotentialWin(tempCoupon);

    if(bOddsLabel)bOddsLabel.textContent='Sistem ('+totalCols+' Kolon)';
    if(bTotalOddsEl)bTotalOddsEl.textContent=APP.basketSystemLevels.map(function(x){return 'S'+x;}).join('+');
    if(bPotentialEl)bPotentialEl.textContent='Min: '+fmtTL(pot.min)+' · Maks: '+fmtTL(pot.max);

  }else{
    if(bOddsLabel)bOddsLabel.textContent='Toplam oran';
    var total=sels.reduce(function(p,s){return p*(Number(s.odd)||1);},1);
    var stake=stakeEl?(Number(stakeEl.value)||0):100;
    if(bTotalOddsEl)bTotalOddsEl.textContent=sels.length?fmtOdd(total):'1.00';
    if(bPotentialEl)bPotentialEl.textContent=fmtTL(sels.length?stake*total:0);
  }
}

var btnModeNormalEl=document.getElementById('btnModeNormal');
if(btnModeNormalEl){
  btnModeNormalEl.onclick=function(){
    APP.basketMode='normal';
    renderBasket();
  };
}
var btnModeSystemEl=document.getElementById('btnModeSystem');
if(btnModeSystemEl){
  btnModeSystemEl.onclick=function(){
    APP.basketMode='system';
    renderBasket();
  };
}
var bSysMultiplierEl=document.getElementById('bSysMultiplier');
if(bSysMultiplierEl){
  bSysMultiplierEl.oninput=function(){
    APP.basketMultiplier=Math.max(1, parseInt(bSysMultiplierEl.value, 10)||1);
    renderBasket();
  };
}

var bStakeEl=document.getElementById('bStake');
if(bStakeEl)bStakeEl.oninput=renderBasket;
var btnClearBasketEl=document.getElementById('btnClearBasket');
if(btnClearBasketEl)btnClearBasketEl.onclick=function(){APP.basket=[];saveBasket();renderBasket();};
var btnCopyDraft=document.getElementById('btnCopyDraft');
if(btnCopyDraft){
  btnCopyDraft.onclick=function(){
    if(!basket().length){toast('Sepet boş — önce maç ekleyin');return;}
    var txt=basketText();
    copyText(txt).then(function(){
      toast('Kopyalandı · WhatsApp açılıyor...');
    }).catch(function(){});
    
    var waUrl='https://api.whatsapp.com/send?text='+encodeURIComponent(txt);
    if(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)){
      window.location.href='whatsapp://send?text='+encodeURIComponent(txt);
      setTimeout(function(){ window.open(waUrl,'_blank'); }, 500);
    }else{
      window.open(waUrl,'_blank');
    }
  };
}
document.getElementById('btnRefreshBasket').onclick=function(){
  if(!basket().length){toast('Sepet boş');return;}
  var apiSels=basket().filter(function(s){return s.eventId&&s.mktI&&s.no;});
  if(!apiSels.length){toast('Elle girilen seçimler tazelenemez');return;}
  var ids={};apiSels.forEach(function(s){ids[s.eventId]=1;});
  var chain=Promise.resolve(),details={};
  Object.keys(ids).forEach(function(id){
    chain=chain.then(function(){return fetchEventDetailClient(Number(id)).then(function(d){details[id]=d;}).catch(function(){});});
  });
  chain.then(function(){
    var changed=0,gone=0;
    basket().forEach(function(s){
      var d=details[s.eventId];if(!d)return;
      var m=(d.m||[]).filter(function(x){return x.i===s.mktI;})[0];
      var o=m&&m.o.filter(function(x){return x.no===s.no;})[0];
      if(!o){gone++;return;}
      if(Number(o.odd)!==Number(s.odd)){s.odd=o.odd;changed++;}
    });
    saveBasket();renderBasket();
    var msg=changed?changed+' oran güncellendi 🔄':'Oranlar zaten güncel ✓';
    if(gone)msg+=' · '+gone+' seçim bültende bulunamadı (kapanmış olabilir)';
    toast(msg);
  });
};
var _proposeBusy=false;
document.getElementById('btnPropose').onclick=function(ev){
  if(ev){ev.preventDefault();ev.stopPropagation();}
  if(_proposeBusy)return;
  var sels=draft();
  if(!sels.length){toast('Önce seçim ekle');return;}
  var started=sels.filter(function(s){return s.ko&&s.ko*1000<=Date.now();});
  if(started.length){toast('Başlamış maç önerilemez: '+started[0].match);return;}
  var need=countNeededProposals(sels);
  if(!need){toast('Bu seçimler zaten sende');return;}
  if(!assertCanProposeSels(sels))return;
  _proposeBusy=true;
  var btn=document.getElementById('btnPropose');
  if(btn){btn.disabled=true;btn.textContent='Paylaşılıyor…';}
  var created=0,skipped=0,blocked=0;
  var pendingByKey={};
  var chain=Promise.resolve();
  sels.forEach(function(s){
    chain=chain.then(function(){
      var exist=findSameProposal(s);
      if(exist){
        if(exist.by===ME.name||isOnProposal(exist,ME.name)) skipped++;
        else blocked++;
        return;
      }
      var day=matchDayKey(s);
      var cat=proposalCategory(s).k;
      var key=day+'_'+cat;
      var maxCat=typeof CATEGORY_PROP_LIMIT==='number'?CATEGORY_PROP_LIMIT:2;
      var used=myProposalsOnMatchDayByCategory(day,cat)+(pendingByKey[key]||0);
      if(used>=maxCat){blocked++;return;}
      pendingByKey[key]=(pendingByKey[key]||0)+1;
      var p={id:uid(),date:todayStr(),by:ME.name,createdAt:Date.now(),votes:[ME.name],
        match:s.match,league:s.league,ko:s.ko,cls:s.cls||null,market:s.market,pick:s.pick,odd:s.odd,initialOdd:s.odd,eventId:s.eventId,mktI:s.mktI,no:s.no,
        comment:String(s.comment||'').trim()};
      return mutate('addProposal',p).then(function(b){
        created++;
      });
    });
  });
  chain.then(function(){
    APP.draft=[];APP.draftDockCollapsed=true;saveDraft();renderBuilder();renderMatches();
    var msg='Önerilere eklendi';
    if(skipped&&!created)msg='Bu seçimler zaten sende';
    else if(created)msg=created===1?'Önerilere eklendi':'Önerilere eklendi · '+created+' bahis';
    if(blocked)msg+=' · limit veya mükerrer engel';
    toast(msg);
    switchTab('props');
  }).catch(function(){
    toast('Paylaşım başarısız — tekrar dene');
  }).then(function(){
    _proposeBusy=false;
    if(btn){btn.disabled=false;btn.textContent='Paylaş';}
  });
};

document.getElementById('btnSaveCoupon').onclick=function(){
  var sels=basket();
  if(!sels.length){toast('Sepet boş — önerilerden ekle');return;}
  var started=sels.filter(function(s){return s.ko&&s.ko*1000<=Date.now();});
  if(started.length){toast('Sepette başlamış maç var, çıkar: '+started[0].match);return;}

  var isSys=APP.basketMode==='system';
  if(isSys){
    if(sels.length<2){toast('Sistem kuponu için en az 2 maç ekleyin');return;}
    var bankos=sels.filter(function(x){return !!x.banko;});
    if(bankos.length===sels.length){toast('Tüm maçlar banko olamaz (en az 1 normal maç)');return;}
    if(!APP.basketSystemLevels||!APP.basketSystemLevels.length){toast('Lütfen en az bir sistem seviyesi seçin');return;}
    
    var mult=Math.max(1, parseInt(document.getElementById('bSysMultiplier')?document.getElementById('bSysMultiplier').value:1, 10)||1);
    var B=bankos.length, M=sels.length-B;
    var totalCols=0;
    APP.basketSystemLevels.forEach(function(lvl){
      totalCols+=mathChoose(M, lvl-B);
    });
    if(totalCols<=0){toast('Geçersiz sistem kombinasyonu');return;}
    var stake=totalCols*mult;

    var activeLevels=APP.basketSystemLevels.slice().sort(function(a,b){return a-b;});
    var couponType='sistem:'+activeLevels.join(',')+':'+mult;

    var c={
      id:uid(),
      date:document.getElementById('bDate').value||todayStr(),
      type:couponType,
      stake:stake,
      override:null,
      createdAt:Date.now(),
      createdBy:ME.name,
      system:{
        isSystem:true,
        levels:activeLevels,
        multiplier:mult,
        columns:totalCols
      },
      selections:sels.map(function(s){
        var x=JSON.parse(JSON.stringify(s));
        x.result='open';
        x.banko=!!s.banko;
        var names=selectionProposers(s);
        if(names.length){x.by=names[0];x.also=names.slice(1);}
        return x;
      })
    };

    mutate('saveCoupon',c).then(function(){
      APP.basket=[];saveBasket();renderBasket();
      toast('Sistem kuponu oluşturuldu ('+totalCols+' Kolon) · '+fmtTL(stake)+' kasadan düştü');
      switchTab('coupons');
    });
    return;
  }

  // Normal Kupon
  var stake=Number(document.getElementById('bStake').value)||0;
  if(stake<=0){toast('Yatırım tutarı gir');return;}
  var c={id:uid(),date:document.getElementById('bDate').value||todayStr(),type:document.getElementById('bType').value,
    stake:stake,override:null,createdAt:Date.now(),createdBy:ME.name,
    selections:sels.map(function(s){
      var x=JSON.parse(JSON.stringify(s));x.result='open';x.banko=false;
      var names=selectionProposers(s);
      if(names.length){x.by=names[0];x.also=names.slice(1);}
      return x;
    })};
  mutate('saveCoupon',c).then(function(){
    APP.basket=[];saveBasket();renderBasket();
    toast('Kupon oluşturuldu · '+fmtTL(stake)+' kasadan düştü');switchTab('coupons');
  });
};

function basketText(){
  var sels=basket();
  var isSys=APP.basketMode==='system';
  if(isSys){
    var bankos=sels.filter(function(x){return !!x.banko;});
    var nonBankos=sels.filter(function(x){return !x.banko;});
    var B=bankos.length, M=nonBankos.length;
    var activeLevels=(APP.basketSystemLevels||[]).slice().sort(function(a,b){return a-b;});
    var mult=APP.basketMultiplier||1;
    var totalCols=0;
    activeLevels.forEach(function(lvl){ totalCols+=mathChoose(M, lvl-B); });
    var totalStake=totalCols*mult;
    var tempC={
      isSystem:true,type:'sistem:'+activeLevels.join(',')+':'+mult,stake:totalStake,selections:sels,
      system:{levels:activeLevels, multiplier:mult}
    };
    var pot=couponPotentialWin(tempC);

    return '🎲 SİSTEM KUPONU ('+activeLevels.join(',')+') – '+new Date().toLocaleDateString('tr-TR',{day:'numeric',month:'long'})+'\n'+
      sels.map(function(s,i){
        var bTxt=s.banko?'[BANKO] ':'';
        return (i+1)+') '+bTxt+s.match+' | '+s.market+': '+s.pick+' @'+fmtOdd(s.odd)+(selectionProposersText(s)?' ('+selectionProposersText(s)+')':'');
      }).join('\n')+
      '\n──────────\n'+
      'Kolon Sayısı: '+totalCols+' · Misli: '+mult+'x\n'+
      'Kupon Bedeli: '+fmtTL(totalStake)+'\n'+
      'Olası Kazanç: Min '+fmtTL(pot.min)+' · Maks '+fmtTL(pot.max);
  }

  var total=sels.reduce(function(p,s){return p*(Number(s.odd)||1);},1);
  var stake=Number(document.getElementById('bStake').value)||0;
  var type=TYPE_WA[document.getElementById('bType').value]||'KUPON';
  return type+' KUPON – '+new Date().toLocaleDateString('tr-TR',{day:'numeric',month:'long'})+'\n'+
    sels.map(function(s,i){return (i+1)+') '+s.match+' | '+s.market+': '+s.pick+' @'+fmtOdd(s.odd)+(selectionProposersText(s)?' ('+selectionProposersText(s)+')':'');}).join('\n')+
    '\n──────────\nToplam Oran: '+fmtOdd(total)+'\nYatırım: '+fmtTL(stake)+'\nOlası Kazanç: '+fmtTL(stake*total);
}
function openIddaaExportModal(sels, totalOdds, stake) {
  if (!sels || !sels.length) { toast('Kupon boş'); return; }
  var modal = document.getElementById('modal'), box = document.getElementById('modalBox');
  if (!modal || !box) return;

  var picks = sels.map(function(s) {
    var parts = (s.match || '').split(/\s*[–\-vs\.]+\s*/);
    var home = parts[0] ? parts[0].trim() : s.match;
    var away = parts[1] ? parts[1].trim() : '';
    return {
      eventId: s.eventId || null,
      match: s.match,
      home: home,
      away: away,
      market: s.market || 'Maç Sonucu',
      pick: s.pick,
      odd: Number(s.odd) || 1.80
    };
  });

  var exportData = {
    app: 'Clasura',
    date: todayStr(),
    totalOdd: totalOdds || fmtOdd(picks.reduce(function(p, s) { return p * (Number(s.odd) || 1); }, 1)),
    stake: stake || 100,
    picks: picks
  };

  var payloadJson = JSON.stringify(exportData);

  // Otomatik panoya kopyala
  copyText(payloadJson).then(function() {
    toast('⚡ Kupon verisi kopyalandı!');
  }).catch(function() {});

  // Bookmarklet kodu (iddaa.com üzerinde tek tıkla çalışır)
  var bmkCode = "javascript:(function(){" +
    "var raw='" + encodeURIComponent(payloadJson) + "';" +
    "var data=JSON.parse(decodeURIComponent(raw));" +
    "var picks=data.picks||[];" +
    "var added=0;" +
    "picks.forEach(function(p){" +
      "var btn=null;" +
      "if(p.eventId){" +
        "btn=document.querySelector('[data-event-id=\"'+p.eventId+'\"], [data-ev=\"'+p.eventId+'\"], [id*=\"'+p.eventId+'\"]');" +
      "}" +
      "if(!btn && p.home){" +
        "var rows=Array.from(document.querySelectorAll('div, tr, li, [class*=\"event\"], [class*=\"match\"]')).filter(function(el){" +
          "var t=(el.textContent||'').toLowerCase();" +
          "return t.includes(p.home.toLowerCase());" +
        "});" +
        "if(rows.length){" +
          "var btns=rows[rows.length-1].querySelectorAll('button');" +
          "if(p.pick.includes('1') && btns[0]) btn=btns[0];" +
          "else if((p.pick.includes('X')||p.pick.includes('0')) && btns[1]) btn=btns[1];" +
          "else if(p.pick.includes('2') && btns[2]) btn=btns[2];" +
        "}" +
      "}" +
      "if(btn){ btn.click(); added++; }" +
    "});" +
    "alert('✅ Clasura Kuponu iddaa.com sepetine aktarıldı! ('+added+'/'+picks.length+' maç eklendi)');" +
  "})();";

  var matchesHtml = picks.map(function(p, i) {
    var searchUrl = 'https://www.iddaa.com/program/futbol?arama=' + encodeURIComponent(p.home || p.match);
    return '<div style="display:flex;justify-content:space-between;align-items:center;background:#142347;padding:10px 12px;border-radius:10px;border:1px solid #25396e;margin-bottom:8px;font-size:12px;">' +
      '<div style="text-align:left;line-height:1.4;">' +
        '<div style="color:#fff;-webkit-text-fill-color:#fff;font-weight:800;font-size:13px;">' + (i + 1) + '. ' + esc(p.match) + '</div>' +
        '<div style="color:#ffb92e;-webkit-text-fill-color:#ffb92e;font-weight:700;margin-top:2px;">' + esc(p.market) + ': ' + esc(p.pick) + ' <span style="color:#3dd68c;-webkit-text-fill-color:#3dd68c;margin-left:4px;">@' + fmtOdd(p.odd) + '</span></div>' +
        (p.eventId ? '<div style="color:#788db3;font-size:10.5px;margin-top:2px;">İddaa Kodu: <b>' + esc(p.eventId) + '</b></div>' : '') +
      '</div>' +
      '<a href="' + searchUrl + '" target="_blank" rel="noopener" class="btn" style="background:#ff7a1a;color:#070d1a;-webkit-text-fill-color:#070d1a;font-size:11.5px;font-weight:900;padding:6px 12px;border-radius:8px;text-decoration:none;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;">İddaa\'da Aç ↗</a>' +
    '</div>';
  }).join('');

  box.innerHTML = '<div class="modal-shell" style="max-width:440px;">' +
    '<div class="modal-head">' +
      '<div class="modal-head-text">' +
        '<h3 style="display:flex;align-items:center;gap:6px;">⚽ İddaa.com Maçları</h3>' +
        '<p class="modal-sub">' + picks.length + ' Maç · Toplam Oran: @' + exportData.totalOdd + '</p>' +
      '</div>' +
      '<button type="button" class="modal-x" id="mX" aria-label="Kapat"><ion-icon name="close-outline"></ion-icon></button>' +
    '</div>' +
    '<div class="modal-body" style="padding:14px;max-height:70vh;overflow-y:auto;">' +

      '<div style="margin-bottom:12px;text-align:left;">' +
        '<p style="font-size:11.5px;color:#a8b8db;line-height:1.4;margin:0 0 10px 0;">' +
          'Aşağıdaki butonlara tıklayarak her maçın <b>İddaa.com</b> sayfasına doğrudan gidebilir ve tercihinizi seçebilirsiniz:' +
        '</p>' +
      '</div>' +

      matchesHtml +

      '<div style="margin-top:14px;display:flex;gap:8px;">' +
        '<a href="https://www.iddaa.com/program/futbol" target="_blank" rel="noopener" class="btn primary" style="flex:1;font-size:11.5px;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;">🌐 İddaa.com\'u Aç ↗</a>' +
        '<button type="button" class="btn" id="btnCopyTextExport" style="flex:1;font-size:11.5px;"><ion-icon name="copy-outline"></ion-icon> Metin Kopyala</button>' +
      '</div>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn primary" id="mClose">Tamam</button></div>' +
  '</div>';

  modal.classList.remove('fullscreen');
  box.classList.remove('fullscreen');
  modal.classList.add('open');
  var x = document.getElementById('mX'), c = document.getElementById('mClose');
  if (x) x.onclick = closeDetailModal;
  if (c) c.onclick = closeDetailModal;

  var copyBtn = document.getElementById('btnCopyTextExport');
  if (copyBtn) {
    copyBtn.onclick = function() {
      var txt = '🎟️ CLASURA KUPONU (@' + exportData.totalOdd + ' Oran · ' + exportData.stake + ' TL)\n' +
        '────────────────────────\n' +
        picks.map(function(p, i) {
          return (i + 1) + '️⃣ ' + (p.eventId ? '[Kod: ' + p.eventId + '] ' : '') + p.match + ' ➡️ ' + p.market + ': ' + p.pick + ' (@' + fmtOdd(p.odd) + ')';
        }).join('\n') +
        '\n────────────────────────\nToplam Oran: @' + exportData.totalOdd + ' | Olası Kazanç: ' + fmtTL(exportData.stake * exportData.totalOdd);
      copyText(txt).then(function() { toast('Metin kopyalandı — İddaa/WhatsApp\'a yapıştırabilirsiniz'); });
    };
  }
}

/* =================== [MODULE: coupons.js] =================== */
"use strict";
/* ============ KUPONLAR ============ */
var couponFilter='open'; // varsayılan: bekleyen kuponlar
var TYPE_TR={banko:'Banko',plase:'Plase',surpriz:'Sürpriz',uzun:'Uzun vadeli',diger:'Diğer'};
var TYPE_WA={banko:'BANKO',plase:'PLASE',surpriz:'SÜRPRİZ',uzun:'UZUN VADELİ',diger:'KUPON'};
var ST_TR={open:'Bekliyor',won:'Tuttu',lost:'Yattı',void:'İade'};
var COUPON_MAX_AGE_MS=30*864e5; // bitmiş kuponlarda 30 günden eski maçları gösterme
function isWorldCupCoupon(c){
  var sels=(c&&c.selections)||[];
  for(var i=0;i<sels.length;i++){
    var s=sels[i]||{};
    var lg=String(s.league||'');
    if(/dünya\s*kupas[ıi]|world\s*cup|\bdk\b/i.test(lg))return true;
    if(Number(s.ci)===WC_CI)return true;
  }
  return false;
}
function couponLatestKickoffMs(c){
  var latest=0;
  ((c&&c.selections)||[]).forEach(function(s){
    var ko=Number(s&&s.ko)||0;
    if(ko>0)latest=Math.max(latest,ko*1000);
  });
  if(!latest&&c&&c.date){
    var t=new Date(c.date+'T23:59:59').getTime();
    if(!isNaN(t))latest=t;
  }
  return latest;
}
function isCouponWithinRetention(c){
  // Bekleyen her zaman görünsün; bitmişlerde son 30 gün
  if(couponStatus(c)==='open')return true;
  var latest=couponLatestKickoffMs(c);
  if(!latest)return true;
  return latest>=(Date.now()-COUPON_MAX_AGE_MS);
}
function couponTypeLabel(c){
  if(isSystemCoupon(c)){
    var cfg=parseSystemConfig(c);
    var lvlStr=(cfg&&cfg.levels&&cfg.levels.length)?cfg.levels.join(','):'';
    return 'Sistem '+(lvlStr?('('+lvlStr+')'):'');
  }
  return TYPE_TR[c.type]||'Kupon';
}

function renderCoupons(){
  var el=document.getElementById('couponList');
  var list=S.coupons.slice().sort(function(a,b){return b.date.localeCompare(a.date)||(b.createdAt||0)-(a.createdAt||0);});
  if(couponFilter!=='all')list=list.filter(function(c){return couponStatus(c)===couponFilter;});
  // Tutan / Yatan / Hepsi: Dünya Kupası bitmiş kuponları gösterme
  list=list.filter(function(c){
    if(isWorldCupCoupon(c)&&couponStatus(c)!=='open')return false;
    return true;
  });
  // 30 günden eski oynanmış (bitmiş) kuponları otomatik gizle
  list=list.filter(isCouponWithinRetention);
  if(!list.length){el.innerHTML='<div class="muted" style="padding:8px">Kupon yok.</div>';return;}
  el.innerHTML=list.map(function(c){
    var isSys=isSystemCoupon(c);
    var st=couponStatus(c),pnl=couponPnl(c);
    var headMeta='',extraPill='';

    if(isSys){
      var ev=evaluateSystemCoupon(c);
      var pot=couponPotentialWin(c);
      extraPill='<span class="pill sys-cols">'+(ev?ev.totalColumns:'–')+' Kolon</span>';
      if(st==='won'){
        headMeta='<span class="muted">'+fmtTL(c.stake)+' · '+(ev?ev.wonColumns:0)+'/'+(ev?ev.totalColumns:0)+' Kolon Tuttu = <b>'+fmtTL(ev?ev.wonPayout:0)+'</b></span>';
      }else if(st==='lost'){
        headMeta='<span class="muted">'+fmtTL(c.stake)+' · '+(ev?ev.totalColumns:0)+' Kolon</span>';
      }else{
        headMeta='<span class="muted">'+fmtTL(c.stake)+' · '+(ev?ev.totalColumns:0)+' Kolon (Maks: <b>'+fmtTL(pot.max)+'</b>)</span>';
      }
    }else{
      var odds=couponOdds(c),pot=c.stake*odds;
      headMeta='<span class="muted">'+fmtTL(c.stake)+' × '+fmtOdd(odds)+' = <b>'+fmtTL(pot)+'</b></span>';
    }

    return '<div class="coupon '+(isSys?'coupon-system':'')+'" data-id="'+c.id+'">'+
      '<div class="chead"><b>'+new Date(c.date+'T12:00').toLocaleDateString('tr-TR',{day:'numeric',month:'short',weekday:'short'})+'</b>'+
      '<span class="pill '+(isSys?'sistem':c.type)+'">'+couponTypeLabel(c)+'</span>'+extraPill+'<span class="pill '+st+'">'+ST_TR[st]+'</span>'+
      '<span class="grow"></span>'+headMeta+'</div>'+
      '<div class="cbody">'+c.selections.map(function(s, idx){
        var bBadge=s.banko?'<span class="leg-banko-tag">B</span>':'';
        return '<div class="legrow" data-idx="'+idx+'" data-sid="'+(s.id||s.propId||s.eventId||('sel_'+idx))+'">'+
        '<div class="lm"><b>'+bBadge+esc(s.match)+'</b><span class="livesc" data-eid="'+(s.eventId||'')+'" data-ko="'+(s.ko!=null?s.ko:'')+'"></span><small>'+esc(s.market)+': <b>'+esc(s.pick)+'</b> @'+fmtOdd(s.odd)+(selectionProposersHtml(s)?' · '+selectionProposersHtml(s):'')+'</small></div>'+
        '<button class="resbtn w '+(s.result==='won'?'on':'')+'" title="Tuttu">✓</button>'+
        '<button class="resbtn l '+(s.result==='lost'?'on':'')+'" title="Yattı">✗</button>'+
        '<button class="resbtn v '+(s.result==='void'?'on':'')+'" title="İade">–</button></div>';
      }).join('')+'</div>'+
      '<div class="cfoot"><span>Net: <b class="'+(pnl>0?'pos':(st==='open'?'muted':'neg'))+'">'+(st==='open'?'Bekliyor':fmtTL(pnl))+'</b></span>'+
      (c.createdBy?'<span class="muted">Yazan: '+nameSpan(c.createdBy)+'</span>':'')+
      '<span class="grow"></span>'+
      '<button class="btn tiny" data-act="copy" title="Kopyala">📋</button>'+
      (st==='open'?'<button class="btn tiny" data-act="iddaa" style="background:#ff7a1a;color:#070d1a;-webkit-text-fill-color:#070d1a;font-weight:800;font-size:11px;" title="İddaa.com\'a Aktar">⚡ İddaa\'ya Yükle</button><button class="btn tiny" data-act="allwon">Hepsi tuttu</button><button class="btn tiny danger" data-act="alllost">Yattı</button>':'<button class="btn tiny" data-act="reopen">Geri aç</button>')+
      '<button class="btn tiny danger" data-act="del">Sil</button></div></div>';
  }).join('');
  el.querySelectorAll('.coupon').forEach(function(box){
    var c=S.coupons.filter(function(x){return x.id===box.dataset.id;})[0];
    if(!c)return;
    box.querySelectorAll('.legrow').forEach(function(row){
      var idx = parseInt(row.dataset.idx, 10);
      var s = (!isNaN(idx) && c.selections[idx]) ? c.selections[idx] : c.selections.filter(function(x){return (x.id||x.propId||x.eventId)===row.dataset.sid;})[0];
      if(!s)return;
      function setRes(v){s.result=s.result===v?'open':v;c.override=null;mutate('updateCoupon',c);}
      row.querySelector('.w').onclick=function(){setRes('won');};
      row.querySelector('.l').onclick=function(){setRes('lost');};
      row.querySelector('.v').onclick=function(){setRes('void');};
    });
    box.querySelectorAll('[data-act]').forEach(function(b){b.onclick=function(){
      var act=b.dataset.act;
      if(act==='del'){if(confirm('Kupon silinsin mi?'))mutate('delCoupon',{id:c.id});}
      else if(act==='allwon'){c.selections.forEach(function(s){s.result='won';});c.override=null;mutate('updateCoupon',c).then(function(){toast('Kupon TUTTU 🎉');});}
      else if(act==='alllost'){c.selections.forEach(function(s){if(s.result==='open'||!s.result)s.result='lost';});c.override='lost';mutate('updateCoupon',c).then(function(){toast('Kupon YATTI ✗');});}
      else if(act==='reopen'){c.override=null;c.selections.forEach(function(s){s.result='open';});mutate('updateCoupon',c);}
      else if(act==='iddaa'){
        var odds=couponOdds(c);
        openIddaaExportModal(c.selections, odds, c.stake);
      }
      else if(act==='copy'){
        var st=couponStatus(c);
        var isSys=isSystemCoupon(c);
        if(isSys){
          var cfg=parseSystemConfig(c);
          var ev=evaluateSystemCoupon(c);
          var pot=couponPotentialWin(c);
          var txt='🎲 SİSTEM KUPONU ('+(cfg.levels.join(','))+') – '+new Date(c.date+'T12:00').toLocaleDateString('tr-TR',{day:'numeric',month:'long'})+(st!=='open'?' ['+ST_TR[st]+']':'')+'\n'+
            c.selections.map(function(s,i){
              var bTxt=s.banko?'[B] ':'';
              return (i+1)+') '+bTxt+s.match+' | '+s.market+': '+s.pick+' @'+fmtOdd(s.odd)+(selectionProposersText(s)?' ('+selectionProposersText(s)+')':'')+(s.result==='won'?' ✓':s.result==='lost'?' ✗':'');
            }).join('\n')+
            '\n──────────\n'+
            'Kolon: '+(ev?ev.totalColumns:'–')+' · Misli: '+(ev?ev.multiplier:1)+'x\n'+
            'Yatırım: '+fmtTL(c.stake)+'\n'+
            (st==='won'?('KAZANÇ ('+(ev?ev.wonColumns:0)+' Kolon): '+fmtTL(ev?ev.wonPayout:0)):('Olası Kazanç: Min '+fmtTL(pot.min)+' · Maks '+fmtTL(pot.max)));
          copyText(txt).then(function(){toast('Kopyalandı');}).catch(function(){toast('Kopyalanamadı');});
        }else{
          var odds=couponOdds(c);
          var txt=(TYPE_WA[c.type]||'KUPON')+' KUPON – '+new Date(c.date+'T12:00').toLocaleDateString('tr-TR',{day:'numeric',month:'long'})+(st!=='open'?' ['+ST_TR[st]+']':'')+'\n'+
            c.selections.map(function(s,i){return (i+1)+') '+s.match+' | '+s.market+': '+s.pick+' @'+fmtOdd(s.odd)+(selectionProposersText(s)?' ('+selectionProposersText(s)+')':'')+(s.result==='won'?' ✓':s.result==='lost'?' ✗':'');}).join('\n')+
            '\n──────────\nToplam Oran: '+fmtOdd(odds)+'\nYatırım: '+fmtTL(c.stake)+'\n'+(st==='won'?'KAZANÇ: '+fmtTL(c.stake*odds):'Olası Kazanç: '+fmtTL(c.stake*odds));
          copyText(txt).then(function(){toast('Kopyalandı');}).catch(function(){toast('Kopyalanamadı');});
        }
      }
    };});
  });
  if(APP.live)updateLiveUI(); // önbellekteki canlı skorları yeniden işle
}
document.querySelectorAll('.cf').forEach(function(b){b.onclick=function(){couponFilter=b.dataset.f;document.querySelectorAll('.cf').forEach(function(x){x.classList.toggle('on',x===b);});renderCoupons();};});

/* =================== [MODULE: live.js] =================== */
"use strict";
/* ============ CANLI SKOR (açık kupondaki başlamış maçlar) ============ */
function updateLiveUI(){
  var m=Object.assign({},APP.liveCache||{},APP.live||{});
  document.querySelectorAll('.livesc').forEach(function(el){
    var sc=m[el.dataset.eid];
    if(sc){
      var fin=scoreIsFinal(sc, el.dataset.ko?Number(el.dataset.ko):null);
      var t=' <b style="color:'+(fin?'var(--green)':'var(--red)')+'">'+(fin?'🏁 ':'🔴 ')+sc.h+'-'+sc.a;
      if(!fin&&sc.min)t+=' · '+sc.min+"'";
      else if(fin)t+=' · MS';
      if((sc.hc||0)+(sc.ac||0)>0)t+=' · K:'+sc.hc+'-'+sc.ac;
      if((sc.hy||0)+(sc.ay||0)>0)t+=' · 🟨'+sc.hy+'-'+sc.ay;
      if((sc.hr||0)+(sc.ar||0)>0)t+=' · 🟥'+sc.hr+'-'+sc.ar;
      el.innerHTML=t+'</b>';
    }
  });
}
/** Canlı skor / settle için uygun saat mi? 18:00–02:00 (yerel). */
function inLiveScoreWindow(d){
  d=d||new Date();
  var h=d.getHours();
  return h>=18||h<2;
}
/**
 * İddaa skor çek + settle.
 * @param {{background?:boolean}} opts background: sekme kapalıyken de çalış (saatlik job)
 */
function maybeFetchLive(opts){
  opts=opts||{};
  if(!opts.background&&document.getElementById('tab-coupons').style.display==='none')return;
  // Pencere dışı: yeni İddaa isteği yok; cache varsa settle dene
  if(!inLiveScoreWindow()){
    if(!opts.background){updateLiveUI();autoSettleOpenCoupons({});}
    return;
  }
  var ids={};
  S.coupons.forEach(function(c){
    if(c.override)return;
    c.selections.forEach(function(s){
      if(s.result!=='open'||!s.eventId||s.ko==null)return;
      var age=Date.now()-Number(s.ko)*1000;
      if(age>=0&&age<8*3600*1000)ids[s.eventId]=1;
    });
  });
  var list=Object.keys(ids).map(Number);
  if(!list.length){
    if(!opts.background)autoSettleOpenCoupons({});
    return;
  }
  // 18–02 arası en fazla saatte 1 İddaa isteği
  if(APP.liveAt&&Date.now()-APP.liveAt<60*60*1000){
    if(!opts.background){updateLiveUI();autoSettleOpenCoupons({});}
    return;
  }
  APP.liveAt=Date.now();
  fetchLiveScoresClient(list).then(function(m){
    mergeLiveCache(m||{});
    APP.live=m||{};
    updateLiveUI();
    return autoSettleOpenCoupons({});
  }).catch(function(){});
}
function hasFinishedOpenCouponLeg(){
  var now=Date.now();
  var minMs=120*60*1000;
  var today=(typeof todayStr==='function')?todayStr():new Date().toISOString().slice(0,10);
  return (S.coupons||[]).some(function(c){
    if(c.override==='won'||c.override==='lost'||c.override==='void')return false;
    var sels=c.selections||[];
    if(!sels.length)return false;
    if(sels.some(function(s){return s.result==='lost';}))return false;
    return sels.some(function(s){
      if((s.result||'open')!=='open'||s.cls==='uzun')return false;
      if(s.ko!=null&&Number(s.ko)>0)return Number(s.ko)*1000<=now-minMs;
      return !!(c.date&&c.date<today);
    });
  });
}
function runAiAutoSettleIfNeeded(manual){
  if(typeof SB_URL==='undefined'||!SB_URL||!hasFinishedOpenCouponLeg())return Promise.resolve();
  if(manual&&typeof toast==='function')toast('Açık kupon maçları Agent ile kontrol ediliyor…');
  return fetch(SB_URL+'/functions/v1/auto-settle-ai',{
    method:'POST',
    headers:{
      'Content-Type':'application/json',
      'apikey':SB_KEY,
      'Authorization':'Bearer '+SB_KEY
    },
    body:'{}'
  }).then(function(r){return r.json().catch(function(){return null;});}).then(function(res){
    if(res&&res.ok&&res.settled>0){
      if(typeof toast==='function')toast('🤖 '+res.settled+' maç otomatik sonuçlandırıldı');
      if(typeof refreshData==='function')return refreshData();
    }
  }).catch(function(err){
    console.warn('[CLASURA] auto-settle-ai çağrılamadı:',err);
  });
}
document.getElementById('btnAutoSettle').addEventListener('click',function(ev){
  ev.preventDefault();
  ev.stopPropagation();
  APP.liveAt=0;
  autoSettleOpenCoupons({manual:true,forceUi:true}).then(function(){
    return runAiAutoSettleIfNeeded(true);
  });
});
// Akşam penceresinde uygulama açıksa saatte bir dene
setInterval(function(){
  if(document.visibilityState==='visible')maybeFetchLive({background:true});
},60*60*1000);

/* =================== [MODULE: stats.js] =================== */
"use strict";
/* ============ İSTATİSTİK ============ */
var chart=null;
/* Kasa başlangıcı tek kaynak olarak Supabase (S.settings.start) üzerinden okunur.
   Raporlama dönemi tüm cihazlarda sabit tutulur; yerel kk-stats-* anahtarları temizlenir. */
var STATS_DEFAULT_START=38707;
var STATS_DEFAULT_FROM='2026-07-20';
try{localStorage.removeItem('kk-stats-start');localStorage.removeItem('kk-stats-from');}catch(e){}
function loadStatsStartBal(){
  return statsStartForEpoch();
}
function saveStatsStartBal(){
  // Bilerek boş: kasa tüm cihazlarda Supabase S.settings.start üzerinden senkronize edilir
}
function statsEpoch(){
  return STATS_DEFAULT_FROM;
}
function statsStartForEpoch(){
  var from=statsEpoch();
  var pre=0;
  (S.adjustments||[]).forEach(function(a){if(String(a.date||'')<from)pre+=Number(a.amount)||0;});
  (S.coupons||[]).forEach(function(c){if(String(c.date||'')<from)pre+=couponPnl(c);});
  return (Number(S.settings&&S.settings.start)||0)+pre;
}
function statsCoupons(){
  var from=statsEpoch();
  return (S.coupons||[]).filter(function(c){return String(c.date||'')>=from;});
}
function statsAdjustments(){
  var from=statsEpoch();
  return (S.adjustments||[]).filter(function(a){return String(a.date||'')>=from;});
}
function proposalStatsDate(p){
  if(p&&p.date)return String(p.date).slice(0,10);
  if(p&&p.createdAt)return dstr(new Date(p.createdAt));
  return '';
}
function statsProposals(){
  var from=statsEpoch();
  return (S.proposals||[]).filter(function(p){
    var d=proposalStatsDate(p);
    return !d||d>=from;
  });
}
function statsBalance(){
  return (typeof balance==='function')?balance():(statsStartForEpoch()+statsAdjustments().reduce(function(a,x){return a+(Number(x.amount)||0);},0)+statsCoupons().reduce(function(a,c){return a+couponPnl(c);},0));
}
function settledNet(){
  var n=0;
  statsAdjustments().forEach(function(a){n+=Number(a.amount)||0;});
  statsCoupons().forEach(function(c){
    var st=couponStatus(c);
    if(st==='open')return;
    n+=couponPnl(c);
  });
  return n;
}
function renderStats(){
  var from=statsEpoch();
  var cs=statsCoupons();
  var settled=cs.filter(function(c){return ['won','lost','void'].indexOf(couponStatus(c))>=0;});
  var won=settled.filter(function(c){return couponStatus(c)==='won';});
  var totStake=cs.reduce(function(a,c){return a+(Number(c.stake)||0);},0);
  var net=settledNet();
  var settledStake=settled.reduce(function(a,c){return a+(Number(c.stake)||0);},0);
  var roi=settledStake?net/settledStake*100:0;
  var startAtEpoch=statsStartForEpoch();
  var kasa=statsBalance();
  document.getElementById('statGrid').innerHTML=[
    ['Güncel Kasa',fmtTL(kasa),kasa>=startAtEpoch?'pos':'neg'],
    ['Net Kâr/Zarar',(net>=0?'+':'')+fmtTL(net),net>=0?'pos':'neg'],
    ['Kupon',cs.length+' adet · '+fmtTL(totStake),''],
    ['Tutan / Yatan',won.length+' / '+settled.filter(function(c){return couponStatus(c)==='lost';}).length,''],
    ['İsabet',settled.length?Math.round(won.length/settled.length*100)+'%':'–',''],
    ['ROI',(roi>=0?'+':'')+roi.toFixed(1)+'%',roi>=0?'pos':'neg']
  ].map(function(x){return '<div class="stat"><label>'+x[0]+'</label><span class="'+x[2]+'">'+x[1]+'</span></div>';}).join('');

  // CLASURA AI PERFORMANSI (Bugünden - 15 Ağustos 2026'dan itibaren sıfırdan başlar)
  var AI_STATS_EPOCH = '2026-08-15';
  var aiProps = (S.proposals || []).filter(function(p){
    if(!isAiBotProposal(p)) return false;
    var d = proposalStatsDate(p);
    return !!d && d >= AI_STATS_EPOCH;
  });
  var liveCache = APP.liveCache || {};
  var aiWon = 0, aiLost = 0, aiOpen = 0, aiTotal = aiProps.length;
  var aiOddsSum = 0;
  
  aiProps.forEach(function(p){
    var r = p.result || (p.cls === 'won' || p.cls === 'lost' ? p.cls : null);
    if(!r || r === 'open'){
      var sc = p.eventId ? liveCache[String(p.eventId)] : null;
      if(sc){
        var g = gradeSelection({eventId: p.eventId, market: p.market, pick: p.pick}, sc);
        if(g){ r = g; p.result = g; }
      }
    }
    if(r === 'won') aiWon++;
    else if(r === 'lost') aiLost++;
    else aiOpen++;
    aiOddsSum += (Number(p.odd) || 1.80);
  });
  
  var aiSettled = aiWon + aiLost;
  var aiHitRate = aiSettled > 0 ? Math.round(aiWon / aiSettled * 100) : 0;
  var aiAvgOdd = aiTotal > 0 ? (aiOddsSum / aiTotal).toFixed(2) : '–';
  var aiNetPnl = aiProps.reduce(function(acc, p){
    var r = p.result || (p.cls === 'won' || p.cls === 'lost' ? p.cls : null);
    if(r === 'won') return acc + ((Number(p.odd) || 1.80) - 1) * 100;
    if(r === 'lost') return acc - 100;
    return acc;
  }, 0);
  
  var aiBadgeEl = document.getElementById('aiHitBadge');
  if(aiBadgeEl){
    aiBadgeEl.textContent = aiSettled > 0 ? ('%' + aiHitRate + ' İsabet (' + aiWon + '/' + aiSettled + ')') : (aiTotal + ' Öneri');
  }
  var aiGridEl = document.getElementById('aiStatGrid');
  if(aiGridEl){
    aiGridEl.innerHTML = [
      ['Toplam Tahmin (Tümü)', aiTotal + ' maç', ''],
      ['Tutan / Yatan (Tümü)', aiWon + ' / ' + aiLost, ''],
      ['Kümülatif İsabet', aiSettled ? (aiHitRate + '%') : '–', aiSettled ? (aiHitRate >= 50 ? 'pos' : 'neg') : ''],
      ['Ortalama Oran', '@' + aiAvgOdd, ''],
      ['Kümülatif Kâr (100 TL)', (aiNetPnl >= 0 ? '+' : '') + fmtTL(aiNetPnl), aiNetPnl >= 0 ? 'pos' : 'neg']
    ].map(function(x){
      return '<div class="stat"><label>' + x[0] + '</label><span class="' + x[2] + '">' + x[1] + '</span></div>';
    }).join('');
  }
  
  var aiTableEl = document.getElementById('aiPerfTable');
  if(aiTableEl){
    var recentAi = aiProps.slice(0, 5);
    var aiRows = recentAi.map(function(p){
      var res = p.result || (p.cls === 'won' || p.cls === 'lost' ? p.cls : null) || 'open';
      var resLabel = res === 'won' ? '<span class="ai-status-pill won">TUTTU</span>' : (res === 'lost' ? '<span class="ai-status-pill lost">YATTI</span>' : '<span class="ai-status-pill open">BEKLİYOR</span>');
      var dateStr = p.date ? p.date.slice(5) : '–';
      return '<tr><td>' + esc(dateStr) + '</td><td><b>' + esc(p.match) + '</b><br><small style="color:#a8b8db">' + esc(p.market) + ': ' + esc(p.pick) + '</small></td><td><b>@' + fmtOdd(p.odd) + '</b></td><td>' + resLabel + '</td></tr>';
    }).join('');
    aiTableEl.innerHTML = '<tr><th>Tarih</th><th>Maç &amp; Tercih</th><th>Oran</th><th>Durum</th></tr>' + (aiRows || '<tr><td colspan="4" class="muted" style="padding:10px;text-align:center">Henüz kaydedilmiş AI tahmini yok.</td></tr>');
  }

  var aiPerfCardEl = document.getElementById('aiPerfCard');
  if(aiPerfCardEl){
    aiPerfCardEl.style.setProperty('display', 'none', 'important');
  }

  var rows=['banko','plase','surpriz','uzun','diger'].map(function(t){
    var tcs=cs.filter(function(c){return c.type===t;});if(!tcs.length)return '';
    var sd=tcs.filter(function(c){return couponStatus(c)!=='open';});
    var w=sd.filter(function(c){return couponStatus(c)==='won';}).length;
    var n=sd.reduce(function(a,c){return a+couponPnl(c);},0);
    return '<tr><td><span class="pill '+t+'">'+TYPE_TR[t]+'</span></td><td>'+tcs.length+'</td><td>'+w+' / '+sd.length+'</td><td>'+(sd.length?Math.round(w/sd.length*100)+'%':'–')+'</td><td class="'+(n>=0?'pos':'neg')+'">'+(n>=0?'+':'')+fmtTL(n)+'</td></tr>';
  }).join('');
  document.getElementById('typeTable').innerHTML='<tr><th>Tür</th><th>Kupon</th><th>Tutan/Biten</th><th>İsabet</th><th>Net</th></tr>'+(rows||'<tr><td colspan="5" class="muted">Bu dönem için kupon yok</td></tr>');

  // Gönüllerin Baronu — 38.707 döneminden itibaren (AI botları hariç)
  var likeMap={};
  var props=statsProposals();
  props.forEach(function(p){
    if(isAiBotProposal(p))return; // AI önerileri Gönüllerin Baronu listesine dahil edilmez
    var votes=p.votes||[];
    var names=[p.by].concat(p.also||[]).filter(Boolean);
    var seen={};
    names.forEach(function(n){
      n=String(n).trim();if(!n||seen[n])return;
      if(/clasura\s*ai/i.test(n)||n.indexOf('🤖')>=0)return; // AI isimleri hariç
      seen[n]=1;
      if(!likeMap[n])likeMap[n]={likes:0,props:0};
      var others=votes.filter(function(v){return String(v).trim()!==n&&!/clasura\s*ai/i.test(v)&&v.indexOf('🤖')<0;}).length;
      likeMap[n].likes+=others;
      likeMap[n].props+=1;
    });
  });
  function likeRatio(row){return row.props?row.likes/row.props:0;}
  var likeNames=Object.keys(likeMap).sort(function(a,b){
    var ra=likeRatio(likeMap[a]),rb=likeRatio(likeMap[b]);
    return rb-ra||likeMap[b].likes-likeMap[a].likes||likeMap[b].props-likeMap[a].props||a.localeCompare(b,'tr');
  });
  var totalLikes=likeNames.reduce(function(a,n){return a+likeMap[n].likes;},0);
  var totalProps=props.filter(function(p){return !isAiBotProposal(p);}).length;
  var likeRows=likeNames.map(function(n,i){
    var row=likeMap[n];
    var crown=i===0&&row.likes>0?' 🏆':'';
    return '<tr><td>'+(i+1)+'. '+nameSpan(n)+crown+'</td><td><b>'+row.likes+'</b></td><td>'+row.props+'</td></tr>';
  }).join('');
  document.getElementById('likesTable').innerHTML=
    '<tr><th>Kişi</th><th>Like</th><th>Öneri</th></tr>'+
    (likeRows||'<tr><td colspan="3" class="muted">Bu dönem için öneri yok</td></tr>')+
    (likeNames.length?'<tr><td><b>Toplam</b></td><td><b>'+totalLikes+'</b></td><td><b>'+totalProps+'</b></td></tr>':'');

  try{renderGrupKarne();}catch(e){}
  var adjs=statsAdjustments();
  document.getElementById('adjTable').innerHTML=adjs.length?'<tr><th>Tarih</th><th>Tutar</th><th>Not</th><th></th></tr>'+
    adjs.map(function(a){return '<tr><td>'+a.date+'</td><td class="'+(a.amount>=0?'pos':'neg')+'">'+(a.amount>=0?'+':'')+fmtTL(a.amount)+'</td><td>'+esc(a.note||'')+'</td><td><button class="btn tiny danger" data-adj="'+a.id+'">✕</button></td></tr>';}).join(''):'';
  document.querySelectorAll('[data-adj]').forEach(function(b){b.onclick=function(){mutate('delAdj',{id:b.dataset.adj});};});

  var evts=[];
  adjs.forEach(function(a){evts.push({d:a.date,v:Number(a.amount)||0});});
  cs.forEach(function(c){evts.push({d:c.date,v:couponPnl(c)});});
  evts.sort(function(a,b){return a.d.localeCompare(b.d);});
  var byDay={};evts.forEach(function(e){byDay[e.d]=(byDay[e.d]||0)+e.v;});
  var days=Object.keys(byDay).sort();
  var run=startAtEpoch;
  var labels=[new Date(from+'T12:00').toLocaleDateString('tr-TR',{day:'numeric',month:'short'})];
  var data=[Math.round(run)];
  days.forEach(function(d){
    run+=byDay[d];
    if(d===from)return;
    labels.push(new Date(d+'T12:00').toLocaleDateString('tr-TR',{day:'numeric',month:'short'}));
    data.push(Math.round(run));
  });
  if(typeof Chart==='undefined'){
    setTimeout(function(){if(typeof Chart!=='undefined')renderStats();},150);
    return;
  }
  if(chart)chart.destroy();
  chart=new Chart(document.getElementById('chart').getContext('2d'),{type:'line',
    data:{labels:labels,datasets:[{label:'Kasa (TL)',data:data,borderColor:'#101f4a',backgroundColor:'rgba(255,122,26,.2)',fill:true,tension:.3,pointRadius:3,pointBackgroundColor:'#ff7a1a'}]},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false}}}});
}
document.getElementById('btnAdj').onclick=function(){
  var amt=Number(document.getElementById('adjAmount').value);
  if(!amt){toast('Tutar gir (eksi de olabilir)');return;}
  mutate('addAdj',{id:uid(),date:todayStr(),amount:amt,note:document.getElementById('adjNote').value.trim(),by:ME.name}).then(function(){
    document.getElementById('adjAmount').value='';document.getElementById('adjNote').value='';
  });
};


/* ============ ÖNERİ KARNESİ (24 Ara 2026) ============ */
/* Kisi bazinda oneri isabeti. Veri agent-onerileri/kasa.json icindeki grup.karne; yoksa kart gizli kalir. */
function renderGrupKarne(){
  var card=document.getElementById('grupKarneCard');
  if(!card)return;
  var k=(typeof AGENT_REPORT_DATA!=='undefined'&&AGENT_REPORT_DATA&&AGENT_REPORT_DATA.grup&&AGENT_REPORT_DATA.grup.karne)||null;
  var card2=document.getElementById('grupKarneDisiCard');
  if(!k||!k.satirlar||!k.satirlar.length){card.style.display='none';if(card2)card2.style.display='none';return;}
  card.style.display='';
  function yz(x){return (x===null||x===undefined)?'–':('%'+String(Number(x).toFixed(1)).replace('.',','));}
  function hucre(b,r){return b&&b.kapanan?('<b'+(r?' class="gk-'+r+'"':'')+'>'+yz(b.isabet)+'</b>'):'<span class="muted">–</span>';}
  function tablo(satirlar){return ''+
    '<tr><th>Kişi</th><th>Toplam</th><th class="gk-banko">Banko</th><th class="gk-plase">Plase</th><th class="gk-surpriz">Sürpriz</th></tr>'+
    satirlar.map(function(s){
      var c=s.siniflar||{};
      return '<tr><td>'+nameSpan(s.ad)+'</td>'+
        '<td>'+hucre(s)+'</td><td>'+hucre(c['BANKO'],'banko')+'</td><td>'+hucre(c['PLASE'],'plase')+'</td><td>'+hucre(c['SÜRPRİZ'],'surpriz')+'</td></tr>';
    }).join('');}
  document.getElementById('grupKarneTable').innerHTML=tablo(k.satirlar);
  if(card2){
    var d=(k.kupon_disi||[]).filter(function(s){return s&&s.kapanan;});
    if(!d.length){card2.style.display='none';}
    else{card2.style.display='';document.getElementById('grupKarneDisiTable').innerHTML=tablo(d);}
  }
}

/* =================== [MODULE: settings.js] =================== */
"use strict";
/* ============ AYARLAR ============ */
function renderSettings(){
  // Alanda Supabase'den gelen güncel kasayı göster; değiştirilip kaydedilirse tüm cihazlarda güncellenir
  var elStart=document.getElementById('setStart');
  if(elStart)elStart.value=Math.round(statsBalance());
  var el=document.getElementById('memberInputs');
  if(el)el.innerHTML=(S.settings.members||[]).map(function(m,i){return '<input data-mi="'+i+'" value="'+esc(m)+'" placeholder="'+(i+1)+'. kişi">';}).join('');

  // Sistem Teşhis & Hata Günlüğü
  var sumEl = document.getElementById('diagErrorSummary');
  var listEl = document.getElementById('diagErrorList');
  if (sumEl && window.APP_ERRORS) {
    var logs = window.APP_ERRORS.getLogs();
    if (!logs || !logs.length) {
      sumEl.textContent = 'Kayıtlı hata yok (Sistem sağlıklı).';
      if (listEl) listEl.style.display = 'none';
    } else {
      sumEl.textContent = 'Son ' + logs.length + ' adet hata/uyarı kaydı:';
      if (listEl) {
        listEl.style.display = 'block';
        listEl.textContent = logs.map(function(l) {
          return '[' + l.ts.slice(11,19) + '] (' + l.src + ':' + l.line + ') ' + l.msg;
        }).join('\n');
      }
    }
  }

  // Öneri Oylarını Göster (Genel — Günde 1 kez)
  var btnReveal = document.getElementById('btnRevealVotes');
  var statusReveal = document.getElementById('revealVotesStatus');
  if (btnReveal) {
    var natOpen = (typeof areProposalVotesNaturallyOpen === 'function') && areProposalVotesNaturallyOpen();
    var usedToday = (typeof isVotesRevealedToday === 'function') && isVotesRevealedToday();

    if (natOpen) {
      btnReveal.disabled = true;
      btnReveal.textContent = 'Oylar Zaten Açık';
      if (statusReveal) statusReveal.textContent = 'Oylar şu an saat kuralı gereği (haftaiçi 18:00, haftasonu 13:00) herkese açık.';
    } else if (usedToday) {
      btnReveal.disabled = true;
      var who = (S && S.votesRevealed && S.votesRevealed.by) ? S.votesRevealed.by : '';
      var atTime = '';
      if (S && S.votesRevealed && S.votesRevealed.at) {
        try {
          var tD = new Date(S.votesRevealed.at);
          atTime = ' (' + tD.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) + ')';
        } catch(e){}
      }
      btnReveal.textContent = 'Oylar Açıldı' + (who ? ' (' + who + ')' : '');
      if (statusReveal) {
        statusReveal.textContent = who
          ? ('Bugün ' + who + ' tarafından' + atTime + ' oylar açıldı. Şu an herkes likeları görebiliyor.')
          : 'Bugünkü oyları açma hakkı kullanıldı. Şu an herkes likeları görebiliyor.';
      }
    } else {
      btnReveal.disabled = false;
      btnReveal.textContent = 'Oyları Göster (Günde 1 Kez)';
      if (statusReveal) statusReveal.textContent = 'Ekipte günde yalnızca 1 kişi basabilir. Bastığınızda oylar HERKESE açılır.';
    }
  }

  // İzin verilen ligler ve switch yapılandırması
  renderLeagueSettings();
}

var btnRevealVotes = document.getElementById('btnRevealVotes');
if (btnRevealVotes) {
  btnRevealVotes.onclick = function() {
    if (typeof areProposalVotesNaturallyOpen === 'function' && areProposalVotesNaturallyOpen()) {
      toast('Oylar şu an zaten herkese açık!');
      return;
    }
    if (typeof isVotesRevealedToday === 'function' && isVotesRevealedToday()) {
      var byWho = (S && S.votesRevealed && S.votesRevealed.by) ? S.votesRevealed.by : 'bir kullanıcı';
      toast('Bugünkü hak zaten kullanıldı (' + byWho + ')!');
      return;
    }

    var today = (typeof todayStr === 'function') ? todayStr() : new Date().toISOString().slice(0, 10);
    var who = (typeof ME !== 'undefined' && ME.name) ? ME.name : 'Bir üye';

    btnRevealVotes.disabled = true;
    btnRevealVotes.textContent = 'Açılıyor...';

    // Önce sunucuda bugün zaten açılmış mı kontrol et (çakışmaları önler)
    sbFetch('analytics_events?event_type=eq.votes_revealed&target_label=eq.' + encodeURIComponent(today) + '&user_name=neq.TestAgent&select=*&limit=1')
      .then(function(existing){
        if (existing && existing.length) {
          var row = existing[0];
          if (!S) S = {};
          S.votesRevealed = { day: today, by: row.user_name || 'Biri', at: row.created_at };
          try { localStorage.setItem('kk-votes-revealed-day', today); } catch(e){}
          toast('Oylar bugün zaten ' + S.votesRevealed.by + ' tarafından açılmış!');
          renderSettings();
          if (typeof renderProps === 'function') {
            try { renderProps(); } catch(e){}
          }
          return;
        }

        // Sunucuya kaydet — tüm grup görsün
        return sbFetch('analytics_events', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: {
            user_name: who,
            event_type: 'votes_revealed',
            target_label: today,
            metadata: JSON.stringify({ by: who, at: new Date().toISOString() })
          }
        }).then(function(res){
          var row = (Array.isArray(res) ? res[0] : res) || {};
          if (!S) S = {};
          S.votesRevealed = {
            day: today,
            by: who,
            at: row.created_at || new Date().toISOString()
          };
          try { localStorage.setItem('kk-votes-revealed-day', today); } catch(e){}
          toast('Oylar tüm ekip için açıldı!');
          renderSettings();
          if (typeof renderProps === 'function') {
            try { renderProps(); } catch(e){}
          }
        });
      })
      .catch(function(err){
        toast('Hata: ' + (err.message || err));
        renderSettings();
      });
  };
}

var btnSaveSettings = document.getElementById('btnSaveSettings');
if (btnSaveSettings) {
  btnSaveSettings.onclick=function(){
    var members=[];
    document.querySelectorAll('#memberInputs input').forEach(function(inp){members[Number(inp.dataset.mi)]=inp.value;});
    var target=Number(document.getElementById('setStart').value);
    if(isNaN(target)){toast('Geçerli bir kasa tutarı gir');return;}
    var currentBal=Math.round(statsBalance());
    var kasaChanged=Math.round(target)!==currentBal;
    var newStart=startBalanceForTarget(target);
    var inps = document.querySelectorAll('.league-toggle-input');
    var lCfg = (typeof getLeagueConfig === 'function') ? getLeagueConfig() : {};
    if(inps && inps.length){
      inps.forEach(function(inp){
        var lid = inp.dataset.leagueId;
        if(lid) lCfg[lid] = !!inp.checked;
      });
    }
    if(typeof saveLeagueConfig === 'function') saveLeagueConfig(lCfg);
    if(typeof invalidateBulletinCache === 'function') invalidateBulletinCache();
    try{localStorage.removeItem('kk-ev-v5');}catch(e){}
    var refreshAfterSave = function(){
      renderHeader();
      if(document.getElementById('tab-stats').style.display!=='none')renderStats();
      if(typeof buildBulletinClient==='function'){
        buildBulletinClient(true).then(function(j){
          if(j&&j.events){
            EV=j.events||[];COMPS=j.comps||COMPS;SPEC=j.specials||SPEC;DAILY=j.daily||DAILY;
            if(typeof registerDailyComps==='function')registerDailyComps(COMPS);
            var fTimeEl=document.getElementById('fetchTime');
            if(fTimeEl)fTimeEl.textContent=new Date().toLocaleTimeString('tr-TR',{hour:'2-digit',minute:'2-digit'})+' · '+EV.length+' maç';
          }
          if(typeof renderLeagueChips==='function')renderLeagueChips();
          if(typeof renderMatches==='function')renderMatches();
        }).catch(function(){});
      }
    };
    if(!kasaChanged){
      toast('Lig tercihleri kaydedildi');
      refreshAfterSave();
      return;
    }
    mutate('saveSettings',{start:newStart,members:members,pin:null}).then(function(){
      toast('Kasa '+fmtTL(target)+' ve lig tercihleri kaydedildi');
      refreshAfterSave();
    });
  };
}

var btnCopyDiag = document.getElementById('btnCopyDiagLogs');
if (btnCopyDiag) {
  btnCopyDiag.onclick = function() {
    if (!window.APP_ERRORS) return;
    var logs = window.APP_ERRORS.getLogs();
    if (!logs || !logs.length) {
      toast('Kopyalanacak hata kaydı yok');
      return;
    }
    var text = JSON.stringify(logs, null, 2);
    if (typeof copyText === 'function') {
      copyText(text);
      toast('Hata logları panoya kopyalandı');
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(function() {
        toast('Hata logları panoya kopyalandı');
      });
    }
  };
}

var btnClearDiag = document.getElementById('btnClearDiagLogs');
if (btnClearDiag) {
  btnClearDiag.onclick = function() {
    if (!window.APP_ERRORS) return;
    window.APP_ERRORS.clearLogs();
    toast('Hata logları temizlendi');
    renderSettings();
  };
}

/* ============ AYARLAR: İZİN VERİLEN LİGLER SWITCH PANELİ ============ */
function renderLeagueSettings(){
  var container = document.getElementById('leagueTogglesList');
  if(!container || typeof LEAGUE_ALLOW === 'undefined') return;

  var cfg = (typeof getLeagueConfig === 'function') ? getLeagueConfig() : {};
  var total = LEAGUE_ALLOW.length;
  var activeCount = 0;
  for(var i=0; i<total; i++){
    var lid = LEAGUE_ALLOW[i].id;
    if(cfg[lid] != null ? cfg[lid] : LEAGUE_ALLOW[i].def) activeCount++;
  }

  // Rozet güncelle
  var badge = document.getElementById('leagueActiveBadge');
  if(badge) badge.textContent = activeCount + ' / ' + total + ' Aktif';

  // Tümünü Aç/Kapat butonu metni güncelle
  var btnAll = document.getElementById('btnToggleAllLeagues');
  if(btnAll) btnAll.textContent = (activeCount === total) ? 'Tümünü Kapat' : 'Tümünü Aç';

  // Ülkeye göre grupla
  var groups = {};
  var groupOrder = [];
  for(var j=0; j<total; j++){
    var item = LEAGUE_ALLOW[j];
    var c = item.country || '🌍 Diğer';
    if(!groups[c]){
      groups[c] = [];
      groupOrder.push(c);
    }
    groups[c].push(item);
  }

  var html = '';
  for(var g=0; g<groupOrder.length; g++){
    var grpName = groupOrder[g];
    var list = groups[grpName];
    html += '<div class="league-group-header" data-group="' + esc(grpName) + '">' + esc(grpName) + '</div>';
    for(var k=0; k<list.length; k++){
      var leg = list[k];
      var isAct = (cfg[leg.id] != null) ? !!cfg[leg.id] : !!leg.def;
      var lblLower = (leg.label || '').toLowerCase();
      var tier = leg.tier || (lblLower.indexOf('kupa') !== -1 ? '🏆 Ulusal Kupa' : '⭐ 1. Seviye Lig');
      var desc = leg.desc || '';
      var searchTerms = (leg.label + ' ' + leg.country + ' ' + desc + ' ' + tier).toLowerCase();

      var tagClass = 'tag-l1';
      if(tier.indexOf('Kupa') !== -1 || tier.indexOf('🏆') !== -1 || tier.indexOf('👑') !== -1 || tier.indexOf('🥇') !== -1) {
        tagClass = 'tag-cup';
      } else if(tier.indexOf('2.') !== -1 || tier.indexOf('⚽') !== -1) {
        tagClass = 'tag-l2';
      } else if(tier.indexOf('3.') !== -1 || tier.indexOf('🥉') !== -1) {
        tagClass = 'tag-l3';
      } else if(tier.indexOf('UEFA') !== -1 || tier.indexOf('🌟') !== -1 || tier.indexOf('🛡️') !== -1 || tier.indexOf('🎯') !== -1 || tier.indexOf('🌍') !== -1) {
        tagClass = 'tag-uefa';
      }

      var subHtml = '<span class="switch-tag ' + tagClass + '">' + esc(tier) + '</span>';
      if(desc){
        subHtml += '<span class="switch-desc-text">' + esc(desc) + '</span>';
      }

      html += '<div class="switch-row" data-id="' + esc(leg.id) + '" data-search="' + esc(searchTerms) + '" data-group="' + esc(grpName) + '">' +
        '<div class="switch-label-group">' +
          '<div class="switch-label-name">' + esc(leg.label) + '</div>' +
          '<div class="switch-label-sub">' + subHtml + '</div>' +
        '</div>' +
        '<label class="ui-switch" aria-label="' + esc(leg.label) + '">' +
          '<input type="checkbox" class="league-toggle-input" data-league-id="' + esc(leg.id) + '"' + (isAct ? ' checked' : '') + '>' +
          '<span class="slider"></span>' +
        '</label>' +
      '</div>';
    }
  }
  container.innerHTML = html;

  // Switch dinleyicileri & Satır Tıklama
  container.querySelectorAll('.switch-row').forEach(function(row){
    var inp = row.querySelector('.league-toggle-input');
    if(!inp) return;

    function applyChange(checked, showToastMsg){
      var id = inp.dataset.leagueId;
      if(typeof setLeagueActive === 'function') setLeagueActive(id, checked);
      if(typeof invalidateBulletinCache === 'function') invalidateBulletinCache();
      try{localStorage.removeItem('kk-ev-v5');}catch(e){}

      var curCfg = (typeof getLeagueConfig === 'function') ? getLeagueConfig() : {};
      var curActive = 0;
      for(var m=0; m<total; m++){
        var curLid = LEAGUE_ALLOW[m].id;
        if(curCfg[curLid] != null ? curCfg[curLid] : LEAGUE_ALLOW[m].def) curActive++;
      }
      if(badge) badge.textContent = curActive + ' / ' + total + ' Aktif';
      if(btnAll) btnAll.textContent = (curActive === total) ? 'Tümünü Kapat' : 'Tümünü Aç';

      if(showToastMsg){
        var legObj = (typeof getLeagueAllow === 'function') ? getLeagueAllow(id) : null;
        var legName = legObj ? legObj.label : id;
        toast(legName + (checked ? ' açıldı (Kaydedildi)' : ' kapatıldı (Kaydedildi)'));
      }

      if(typeof renderLeagueChips === 'function') renderLeagueChips();
      if(typeof renderMatches === 'function') renderMatches();

      if(typeof buildBulletinClient === 'function'){
        buildBulletinClient(true).then(function(j){
          if(j && j.events){
            EV = j.events || [];
            COMPS = j.comps || COMPS;
            SPEC = j.specials || SPEC;
            DAILY = j.daily || DAILY;
            if(typeof registerDailyComps === 'function') registerDailyComps(COMPS);
            var fTimeEl = document.getElementById('fetchTime');
            if(fTimeEl) fTimeEl.textContent = new Date().toLocaleTimeString('tr-TR', {hour:'2-digit', minute:'2-digit'}) + ' · ' + EV.length + ' maç';
          }
          if(typeof renderLeagueChips === 'function') renderLeagueChips();
          if(typeof renderMatches === 'function') renderMatches();
        }).catch(function(){});
      }
    }

    inp.onchange = function(){
      applyChange(inp.checked, true);
    };

    row.onclick = function(e){
      if(e.target === inp || e.target.closest('.ui-switch')) return;
      inp.checked = !inp.checked;
      applyChange(inp.checked, true);
    };
  });
}

function initLeagueSettingsEvents(){
  var btnSaveL = document.getElementById('btnSaveLeagueSettings');
  if(btnSaveL){
    btnSaveL.onclick = function(){
      var inps = document.querySelectorAll('.league-toggle-input');
      var cfg = (typeof getLeagueConfig === 'function') ? getLeagueConfig() : {};
      if(inps && inps.length){
        inps.forEach(function(inp){
          var lid = inp.dataset.leagueId;
          if(lid) cfg[lid] = !!inp.checked;
        });
      }
      if(typeof saveLeagueConfig === 'function') saveLeagueConfig(cfg);
      if(typeof invalidateBulletinCache === 'function') invalidateBulletinCache();
      try{localStorage.removeItem('kk-ev-v5');}catch(e){}
      renderLeagueSettings();
      toast('Lig tercihleri kaydedildi, bülten güncelleniyor…');
      if(typeof buildBulletinClient === 'function'){
        buildBulletinClient(true).then(function(j){
          if(j && j.events){
            EV = j.events || [];
            COMPS = j.comps || COMPS;
            SPEC = j.specials || SPEC;
            DAILY = j.daily || DAILY;
            if(typeof registerDailyComps === 'function') registerDailyComps(COMPS);
          }
          if(typeof renderLeagueChips === 'function') renderLeagueChips();
          if(typeof renderMatches === 'function') renderMatches();
          toast('Bülten güncellendi (' + EV.length + ' maç)');
        }).catch(function(){
          toast('Ligler kaydedildi');
        });
      }
    };
  }

  var btnAll = document.getElementById('btnToggleAllLeagues');
  if(btnAll){
    btnAll.onclick = function(){
      if(typeof LEAGUE_ALLOW === 'undefined') return;
      var cfg = (typeof getLeagueConfig === 'function') ? getLeagueConfig() : {};
      var total = LEAGUE_ALLOW.length;
      var activeCount = 0;
      for(var i=0; i<total; i++){
        var lid = LEAGUE_ALLOW[i].id;
        if(cfg[lid] != null ? cfg[lid] : LEAGUE_ALLOW[i].def) activeCount++;
      }
      var targetState = (activeCount !== total);
      if(typeof setAllLeaguesActive === 'function') setAllLeaguesActive(targetState);
      if(typeof invalidateBulletinCache === 'function') invalidateBulletinCache();
      try{localStorage.removeItem('kk-ev-v5');}catch(e){}
      renderLeagueSettings();
      if(typeof renderLeagueChips === 'function') renderLeagueChips();
      if(typeof renderMatches === 'function') renderMatches();
      toast(targetState ? 'Tüm Avrupa ligleri açıldı (Kaydedildi)' : 'Tüm ligler kapatıldı (Kaydedildi)');
      if(typeof buildBulletinClient === 'function'){
        buildBulletinClient(true).then(function(j){
          if(j && j.events){
            EV = j.events || [];
            COMPS = j.comps || COMPS;
            SPEC = j.specials || SPEC;
            DAILY = j.daily || DAILY;
            if(typeof registerDailyComps === 'function') registerDailyComps(COMPS);
          }
          if(typeof renderLeagueChips === 'function') renderLeagueChips();
          if(typeof renderMatches === 'function') renderMatches();
        }).catch(function(){});
      }
    };
  }

  var btnReset = document.getElementById('btnResetLeagues');
  if(btnReset){
    btnReset.onclick = function(){
      if(typeof resetLeagueConfigToDefaults === 'function') resetLeagueConfigToDefaults();
      if(typeof invalidateBulletinCache === 'function') invalidateBulletinCache();
      try{localStorage.removeItem('kk-ev-v5');}catch(e){}
      renderLeagueSettings();
      if(typeof renderLeagueChips === 'function') renderLeagueChips();
      if(typeof renderMatches === 'function') renderMatches();
      toast('Lig ayarları varsayılana döndürüldü (Kaydedildi)');
      if(typeof buildBulletinClient === 'function'){
        buildBulletinClient(true).then(function(j){
          if(j && j.events){
            EV = j.events || [];
            COMPS = j.comps || COMPS;
            SPEC = j.specials || SPEC;
            DAILY = j.daily || DAILY;
            if(typeof registerDailyComps === 'function') registerDailyComps(COMPS);
          }
          if(typeof renderLeagueChips === 'function') renderLeagueChips();
          if(typeof renderMatches === 'function') renderMatches();
        }).catch(function(){});
      }
    };
  }

  var searchInp = document.getElementById('leagueSearchInput');
  if(searchInp){
    searchInp.oninput = function(){
      var q = (searchInp.value || '').trim().toLowerCase();
      var container = document.getElementById('leagueTogglesList');
      if(!container) return;
      var rows = container.querySelectorAll('.switch-row');
      var groupVisibleCount = {};

      rows.forEach(function(row){
        var text = row.dataset.search || '';
        var grp = row.dataset.group || '';
        var matches = !q || text.indexOf(q) >= 0;
        row.style.display = matches ? '' : 'none';
        if(matches) groupVisibleCount[grp] = (groupVisibleCount[grp] || 0) + 1;
      });

      var headers = container.querySelectorAll('.league-group-header');
      headers.forEach(function(hdr){
        var grp = hdr.dataset.group || '';
        hdr.style.display = (!q || (groupVisibleCount[grp] && groupVisibleCount[grp] > 0)) ? '' : 'none';
      });
    };
  }
}

// Sayfa yüklendiğinde buton ve arama dinleyicilerini başlat
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initLeagueSettingsEvents);
} else {
  initLeagueSettingsEvents();
}

/* =================== [MODULE: analytics.js] =================== */
"use strict";
/* ============ ANALYTICS ENGINE ============ */
/* analytics_events Supabase yazimi kaldirildi — gereksiz DB yuku */
function trackEvent(eventType, label, meta) { /* no-op */ }

/* =================== [MODULE: agent-onerileri.js] =================== */
"use strict";
/* ============ AGENT ÖNERİLERİ (GÜNLÜK BAHİS RAPORU) ============ */

var AGENT_REPORT_DATA = null;
var AGENT_REPORT_LOADING = false;
var AGENT_BETS_MAP = {};

function formatTrDate(isoDate) {
  if (!isoDate) return '';
  try {
    var parts = isoDate.split('-');
    if (parts.length === 3) {
      var d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
      return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
    }
  } catch (e) {}
  return isoDate;
}

function getAgentBetKey(b) {
  return String(b.bet_id || (b.mac + '_' + b.secim)).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function isBetInProposals(b) {
  if (!b) return false;
  var matchNorm = String(b.mac || '').replace(/–/g, ' - ').trim().toLowerCase();
  var pickNorm = String(b.secim || '').trim().toLowerCase();
  return (S.proposals || []).some(function(p) {
    var pm = String(p.match || '').replace(/–/g, ' - ').trim().toLowerCase();
    var pp = String(p.pick || '').trim().toLowerCase();
    return pm === matchNorm && pp === pickNorm;
  });
}

async function postAgentBetToProposals(b, btn) {
  if (!b) return;
  var matchName = (b.mac || '').replace(/–/g, ' - ');

  if (isBetInProposals(b)) {
    toast('Bu seçim zaten Öneriler akışında mevcut!');
    if (btn) {
      btn.disabled = true;
      btn.className = 'btn tiny secondary agent-posted-btn';
      btn.innerHTML = '<ion-icon name="checkmark-done-outline"></ion-icon> Önerilerde Yayında';
    }
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<ion-icon name="sync-outline" class="spin-icon"></ion-icon> Ekleniyor…';
  }

  var cat = oddClass(b.oran).k;
  var seritLabel = b.serit ? b.serit.toUpperCase() : 'DEĞER';
  var kararLabel = (b.karar && b.karar !== 'dikkatle oyna') ? b.karar.toUpperCase() : '';   // 2 Kas 2026 gece: "dikkatle oyna" yazılmaz

  var koVal = null;
  if (b.kickoff_trt) {
    try {
      var dStr = (AGENT_REPORT_DATA && AGENT_REPORT_DATA.tarih) || todayStr();
      var iso = dStr + 'T' + b.kickoff_trt + ':00+03:00';
      var dt = new Date(iso);
      if (!isNaN(dt.getTime())) {
        koVal = Math.floor(dt.getTime() / 1000);
      }
    } catch(e) {}
  }

  var payload = {
    id: uid(),
    date: (AGENT_REPORT_DATA && AGENT_REPORT_DATA.tarih) || todayStr(),
    by_name: '🤖 Clasura AI',
    match: matchName,
    league: b.lig || '',
    market: b.market || 'Maç Sonucu',
    pick: b.secim,
    odd: Number(b.oran) || 1.80,
    event_id: null,
    ko: koVal,
    cls: (b.sinif || cat).toLowerCase(),
    comment: '🤖 Clasura AI (' + seritLabel + (kararLabel ? ' · ' + kararLabel : '') + '): ' + (b.gerekce || '') +
      (b.tempo ? ' [Tempo: ' + b.tempo + ']' : '') +
      (b.ev_sahasi ? ' [Ev Sahası: ' + b.ev_sahasi + ']' : '') +
      (b.zayif_yani ? ' [Risk: ' + b.zayif_yani + ']' : '')
  };

  try {
    await sbFetch('proposals?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(payload)
    });

    // Anında yerel state'e ekle
    payload.created_at = new Date().toISOString();
    payload.votes = [];
    payload.downs = [];
    if (!S.proposals) S.proposals = [];
    S.proposals.unshift(mapProposal(payload));
    try { renderProps(); } catch (err) {}

    if (btn) {
      btn.disabled = true;
      btn.className = 'btn tiny secondary agent-posted-btn';
      btn.innerHTML = '<ion-icon name="checkmark-circle"></ion-icon> Önerilere Eklendi';
    }
    toast('🤖 ' + matchName + ' (' + (b.kisa || b.secim) + ') Öneriler sekmesine eklendi!');
    refreshData().then(renderProps).catch(function(){});
  } catch (err) {
    console.error('postAgentBetToProposals error:', err);
    // Hata durumunda yerel state güncellemesiyle devam et
    payload.created_at = new Date().toISOString();
    payload.votes = [];
    payload.downs = [];
    if (!S.proposals) S.proposals = [];
    S.proposals.unshift(mapProposal(payload));
    try { renderProps(); } catch (err) {}

    if (btn) {
      btn.disabled = true;
      btn.className = 'btn tiny secondary agent-posted-btn';
      btn.innerHTML = '<ion-icon name="checkmark-circle"></ion-icon> Önerilere Eklendi';
    }
    toast('🤖 ' + matchName + ' (' + (b.kisa || b.secim) + ') Öneriler sekmesine eklendi!');
  }
}

function addAgentBetToBasket(b) {
  try {
    var bsk = basket();
    var matchName = (b.mac || '').replace(/–/g, ' - ');
    var existing = bsk.find(function(x) {
      return (x.match === matchName || x.match === b.mac) && x.pick === b.secim;
    });

    if (existing) {
      toast('Bu seçim zaten kupon sepetinizde!');
      return;
    }

    bsk.push({
      id: uid(),
      propId: 'agent_' + (b.bet_id || uid()),
      eventId: null,
      mktI: null,
      no: null,
      match: matchName,
      league: b.lig || '',
      ko: null,
      cls: (b.sinif || 'banko').toLowerCase(),
      market: b.market || 'Maç Sonucu',
      pick: b.secim,
      odd: Number(b.oran) || 1.80,
      by: '🤖 Clasura AI',
      also: [],
      result: 'open'
    });

    saveBasket();
    try { renderBasket(); } catch (err) {}
    toast('✅ ' + matchName + ' (' + b.secim + ' @' + Number(b.oran).toFixed(2) + ') sepete eklendi!');
  } catch (e) {
    console.error('addAgentBetToBasket error:', e);
    toast('Hata: Kupona eklenemedi');
  }
}

function renderAgentCardHtml(b, isKasa, isOrtak) {
  var betKey = getAgentBetKey(b);
  AGENT_BETS_MAP[betKey] = b;

  var decisionCls = (b.karar === 'oyna' || b.karar === 'kesin oyna') ? 'karar-oyna' : 'karar-dikkat';
  var sinifCls = (b.sinif || '').toLowerCase().replace('\u0307', '');
  var oddVal = (b.oran === null || b.oran === undefined || isNaN(b.oran)) ? '—' : Number(b.oran).toFixed(2);
  var alreadyInProps = isBetInProposals(b);

  var badgesHtml = '';
  if (isOrtak) {
    badgesHtml += '<span class="agent-badge ortak-badge"><ion-icon name="people"></ion-icon> İKİ AGENT ORTAK</span>';
  }
  badgesHtml += '<span class="agent-badge sinif-' + sinifCls + '">' + esc(b.sinif || 'ÖNERİ') + '</span>';
  /* Rozet: ilk ölçümde SADECE puan; sonraki turlarda ilk öneriye göre hız etiketi
     ("hızlandı" / "geri çekildi" / "sabit"). Eski "düşen" kelimesi KALKTI (KURALLAR §C5, 17 Eyl 2026 gece). */
  if (b.puan !== undefined && b.puan !== null) {
    var pStr = '+' + Number(b.puan).toFixed(1).replace('.', ',') + 'p';
    var bandStr = b.band ? ' · ' + esc(b.band) : '';
    var olcumSuffix = b.olcum ? ' · ölçüm ' + esc(b.olcum) : '';
    var hizPrefix = b.hiz ? esc(b.hiz) + ' ' : '';
    var isGeri = (b.hiz === 'geri çekildi');
    badgesHtml += '<span class="agent-badge puan' + (isGeri ? ' puan-geri' : '') + '">' +
      hizPrefix + pStr + bandStr + olcumSuffix + '</span>';
  }
  if (b.karar && b.karar !== 'dikkatle oyna') {   // 2 Kas 2026 gece (Engin): "dikkatle oyna" rozeti kalktı
    badgesHtml += '<span class="agent-badge ' + decisionCls + '">' + esc(b.karar) + '</span>';
  }
  if (b.tur === 'oyuncu') {
    badgesHtml += '<span class="agent-badge oyuncu">🏃 OYUNCU</span>';
  }
  if (b.kasa === 'evet' || isKasa) {
    badgesHtml += '<span class="agent-badge kasa-real">💰 KASADAN</span>';
  }

  var scoresHtml = '';
  if (b.futbol_puan !== null || b.deger_puan !== null) {
    scoresHtml = '<div class="agent-card-scores">';
    if (b.futbol_puan !== null && b.futbol_puan !== undefined) {
      scoresHtml += '<span>⚽ Futbol: <b>' + Number(b.futbol_puan).toFixed(1) + '/10</b></span>';
    }
    if (b.deger_puan !== null && b.deger_puan !== undefined) {
      scoresHtml += '<span>💎 Değer: <b>' + Number(b.deger_puan).toFixed(1) + '/10</b></span>';
    }
    scoresHtml += '</div>';
  }

  var weakHtml = '';
  if (b.zayif_yani) {
    weakHtml = '<div class="agent-card-weak">' +
      '<div class="agent-weak-label"><ion-icon name="alert-circle-outline"></ion-icon> Zayıf Yanı & Risk</div>' +
      '<p>' + esc(b.zayif_yani) + '</p>' +
      '</div>';
  }

  var subInfoHtml = '';
  if (b.xgot) {
    subInfoHtml += '<div class="agent-card-subinfo xgot">' +
      '<div class="subinfo-label"><ion-icon name="football-outline"></ion-icon> Şut Kalitesi (xGOT)</div>' +
      '<p>' + esc(b.xgot) + '</p>' +
      '</div>';
  }
  if (b.tempo) {
    subInfoHtml += '<div class="agent-card-subinfo tempo">' +
      '<div class="subinfo-label"><ion-icon name="speedometer-outline"></ion-icon> Tempo</div>' +
      '<p>' + esc(b.tempo) + '</p>' +
      '</div>';
  }
  if (b.ev_sahasi) {
    subInfoHtml += '<div class="agent-card-subinfo ev_sahasi">' +
      '<div class="subinfo-label"><ion-icon name="home-outline"></ion-icon> Ev Sahası Gücü</div>' +
      '<p>' + esc(b.ev_sahasi) + '</p>' +
      '</div>';
  }
  /* Oneri sonrasi oran kontrolu — yalniz Agent Macau (Engin karari, 17 Eyl 2026, KURALLAR §C4) */
  if (b.kontrol && b.kontrol.durum) {
    var c = b.kontrol;
    var kDurum = String(c.durum || '').trim();
    var kCls = (kDurum === 'geri döndü') ? 'geri' : (kDurum === 'tutuyor' || kDurum === 'hızlandı') ? 'iyi' : 'notr';
    var kIcon = (kDurum === 'geri döndü') ? 'arrow-undo-outline' : (kDurum === 'hızlandı') ? 'flash-outline' : (kDurum === 'tutuyor' ? 'checkmark-circle-outline' : 'time-outline');
    var kMsg = '';
    if (b.ilk && b.ilk.oran != null) {
      kMsg += 'Son durum: <b>' + esc(kDurum) + '</b>';
      if (c.oran != null) {
        kMsg += ' (güncel @' + Number(c.oran).toFixed(2) + (c.puan != null ? ' · ' + (c.puan >= 0 ? '+' : '') + Number(c.puan).toFixed(1).replace('.', ',') + 'p' : '') + ')';
      }
      kMsg += ' · <span class="kontrol-ilk-txt">İlk öneri (' + esc(b.ilk.olcum || '') + '): <b>@' + Number(b.ilk.oran).toFixed(2) + '</b>' + (b.ilk.puan != null ? ' · +' + Number(b.ilk.puan).toFixed(1).replace('.', ',') + 'p' : '') + '</span>';
    } else {
      if (c.oran !== null && c.oran !== undefined && !isNaN(c.oran)) {
        kMsg += 'Oran <b>' + Number(c.oran).toFixed(2) + '</b>';
        if (c.puan !== null && c.puan !== undefined) {
          var pVal = Number(c.puan);
          kMsg += ' · ' + (pVal >= 0 ? '+' : '') + pVal.toFixed(1).replace('.', ',') + 'p';
        }
        kMsg += ' — ';
      }
      kMsg += '<span class="kontrol-durum-txt">' + esc(kDurum) + '</span>';
    }

    subInfoHtml += '<div class="agent-card-subinfo kontrol kontrol-' + kCls + '">' +
      '<div class="subinfo-label"><ion-icon name="' + kIcon + '"></ion-icon> Son Kontrol ' + esc(c.saat || '') + '</div>' +
      '<p>' + kMsg + '</p>' +
      '</div>';
  }
  /* Iki bacak ayni macta TERS yondeyse tek cumle (Engin karari, 12 Eyl 2026) */
  if (b.ters_bacak) {
    subInfoHtml += '<div class="agent-card-subinfo ters">' +
      '<div class="subinfo-label"><ion-icon name="swap-horizontal-outline"></ion-icon> Diğer Bacak</div>' +
      '<p>' + esc(b.ters_bacak) + '</p>' +
      '</div>';
  }
  /* Ortak oneri durumunda para hareketi gerekcesi */
  if (b.gerekce_hareket) {
    subInfoHtml += '<div class="agent-card-subinfo hareket">' +
      '<div class="subinfo-label"><ion-icon name="trending-down-outline"></ion-icon> Para Hareketi Gerekçesi</div>' +
      '<p>' + esc(b.gerekce_hareket) + '</p>' +
      '</div>';
  }

  var postButtonHtml = alreadyInProps
    ? '<button type="button" class="btn tiny secondary agent-posted-btn" disabled>' +
        '<ion-icon name="checkmark-done-outline"></ion-icon> Önerilerde Yayında' +
      '</button>'
    : '<button type="button" class="btn tiny primary agent-share-btn" data-key="' + betKey + '">' +
        '<ion-icon name="sparkles"></ion-icon> Önerilere Ekle (AI)' +
      '</button>';

  var cardClasses = 'agent-card' + (isKasa ? ' is-kasa' : '') + (isOrtak ? ' is-ortak' : '');

  return '<div class="' + cardClasses + '">' +
    '<div class="agent-card-top">' +
      '<div class="agent-card-left">' +
        '<div class="agent-match-title">' + esc(b.mac) + '</div>' +
        '<div class="agent-match-meta">' +
          '<span class="meta-tag">' + esc(b.lig) + '</span>' +
          (b.kickoff_trt ? '<span class="meta-tag"><ion-icon name="time-outline"></ion-icon> ' + esc(b.kickoff_trt) + '</span>' : '') +
          '<span class="meta-tag mkt">' + esc(b.market) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="agent-odds-box">' +
        '<div class="agent-odd-num">' + oddVal + '</div>' +
        '<div class="agent-pick-lbl">' + esc(b.kisa || b.secim) + '</div>' +
      '</div>' +
    '</div>' +
    '<div class="agent-badges-row">' + badgesHtml + '</div>' +
    scoresHtml +
    '<div class="agent-card-reason">' + esc(b.gerekce || '') + '</div>' +
    weakHtml +
    subInfoHtml +
    '<div class="agent-card-actions">' +
      '<button type="button" class="btn tiny secondary agent-cart-btn" data-key="' + betKey + '" title="Kupon Sepetine Ekle">' +
        '<ion-icon name="cart-outline"></ion-icon> Sepete' +
      '</button>' +
      postButtonHtml +
    '</div>' +
  '</div>';
}

function renderAgentReport(data) {
  var container = document.getElementById('agentReportContainer');
  if (!container) return;
  if (!data) {
    container.innerHTML = '<div class="empty-state"><ion-icon name="alert-circle-outline"></ion-icon><p>Agent raporu yüklenemedi.</p></div>';
    return;
  }

  AGENT_BETS_MAP = {};
  var d = data;
  var html = '';

  // 1. Üst Başlık & Zaman
  var dateStr = formatTrDate(d.tarih);
  var timeStr = (d.uretim_zamani ? d.uretim_zamani.slice(11, 16) : '') || (d.veri_damgasi && d.veri_damgasi.oran_fotografi_saat) || (d.hareket_tablo && d.hareket_tablo.son) || '';
  html += '<div class="agent-header">' +
    '<div class="ah-title-row">' +
      '<div class="ah-title-wrap">' +
        '<span class="ah-pill">GÜNLÜK BAHİS RAPORU</span>' +
        '<h2>AI Önerileri</h2>' +
      '</div>' +
      '<button type="button" class="btn tiny secondary" id="btnRefreshAgentReport" title="Yenile">' +
        '<ion-icon name="refresh-outline"></ion-icon>' +
      '</button>' +
    '</div>' +
    '<div class="ah-date-sub">' +
      '<span><ion-icon name="calendar-outline"></ion-icon> ' + esc(dateStr) + '</span>' +
      (timeStr ? '<span><ion-icon name="time-outline"></ion-icon> Son Ölçüm: ' + esc(timeStr) + '</span>' : '') +
    '</div>';

  // 1b. Günün Analiz Özeti — 2 Kas 2026 gece KALDIRILDI (Engin). `ozet` yalnız index.json önizlemesi içindir.

  html += '</div>';

  // 2. İki Agent'ın Ortak Önerdiği Bahisler — 2 Kas 2026 gece KALDIRILDI (Engin). `ortak` JSON'da durur, çizilmez.

  // 3. Bacak Önerileri (Meşin Yuvarlak & Agent Macau)
  var ALT_LEG_MAP = {
    futbol: "Sadece Futbol",
    hareket: "Para Hareketi",
    deger: "Dünya Fiyatına Göre",
    x: "Dış Kaynak — Agent Değil",
    1: "Value Betting",
    2: "Sadece Futbol",
    3: "Macau Hareketi"
  };

  // "Bacak Önerileri" başlığı 2 Kas 2026 gece KALDIRILDI (Engin).
  html += '<div class="agent-section">';

  // X — @futbolapexx en başta (Engin, 2 Kas 2026 gece); JSON sırası değişmez
  var bacakSira = (d.bacaklar || []).filter(function(b) { return b.kod === 'x'; })
    .concat((d.bacaklar || []).filter(function(b) { return b.kod !== 'x'; }));
  bacakSira.forEach(function(bc) {
    var subLabel = ALT_LEG_MAP[bc.kod] || ALT_LEG_MAP[bc.no] || bc.alt_baslik || '';
    var bacakHeader = bc.no ? ('Bacak ' + bc.no + ' · ' + bc.ad) : bc.ad;
    var timeTag = bc.kontrol_saati
      ? '<span class="bacak-time-tag"><ion-icon name="time-outline"></ion-icon> Kontrol ' + esc(bc.kontrol_saati) + '</span>'
      : '';
    var pencereTag = (bc.kod === 'hareket' && d.pencere && d.pencere.metin)
      ? '<span class="bacak-pencere-badge">' + esc(d.pencere.metin) + '</span>'
      : '';

    html += '<div class="agent-bacak-group">' +
      '<div class="agent-bacak-title">' +
        '<div class="bacak-title-left">' +
          '<h4>' + (bc.ikon || '📌') + ' ' + esc(bacakHeader) + '</h4>' +
          '<div class="bacak-title-sub-row">' +
            (subLabel ? '<span class="bacak-sub">' + esc(subLabel) + '</span>' : '') +
            pencereTag +
          '</div>' +
        '</div>' +
        timeTag +
      '</div>';

    if (bc.uyarilar && bc.uyarilar.length) {
      bc.uyarilar.forEach(function(u) {
        html += '<div class="agent-warn-box"><ion-icon name="warning-outline"></ion-icon> ' + esc(u) + '</div>';
      });
    }

    // "Neye bakıyoruz?" açılır kutusu, metin rapordan gelir (Engin, 18 Ara 2026)
    if (bc.neye_bakiyoruz && bc.neye_bakiyoruz.length) {
      html += '<details class="agent-sozluk">' +
        '<summary><ion-icon name="help-circle-outline"></ion-icon> Neye bakıyoruz?</summary><ul>' +
        bc.neye_bakiyoruz.map(function(m) { return '<li><b>' + esc(m[0]) + ':</b> ' + esc(m[1]) + '</li>'; }).join('') +
      '</ul></details>';
    }

    if (bc.oneriler && bc.oneriler.length > 0) {
      if (bc.bantli) {
        // Günlük Agent Önerileri: Banko / Plase / Sürpriz ayrımı (Engin, 18 Ara 2026)
        [['BANKO', 'Banko'], ['PLASE', 'Plase'], ['SÜRPRİZ', 'Sürpriz']].forEach(function(s) {
          var L = bc.oneriler.filter(function(b) { return b.sinif === s[0]; });
          html += '<h5 class="agent-bant-title">' + s[1] + '</h5>';
          if (!L.length) {
            var bos = (bc.bos_siniflar || []).indexOf(s[0]) !== -1;
            html += '<div class="agent-empty-leg">' + (bos ? 'Bugün bu bantta önerimiz yok.' : 'Bu banttaki maçlar başladı.') + '</div>';
            return;
          }
          html += '<div class="agent-cards-grid">';
          L.forEach(function(b) { html += renderAgentCardHtml(b, false); });
          html += '</div>';
        });
      } else {
        html += '<div class="agent-cards-grid">';
        bc.oneriler.forEach(function(b) { html += renderAgentCardHtml(b, false); });
        html += '</div>';
      }
      if (!bc.bantli && bc.bos_siniflar && bc.bos_siniflar.length) {
        html += '<div class="agent-empty-leg" style="margin-top:8px;"><ion-icon name="remove-circle-outline"></ion-icon> ' +
          esc(bc.bos_siniflar.join(' ve ') + ' sınıfında savunulabilir aday yok — boş bırakıldı.') + '</div>';
      }
    } else {
      var emptyMsg = (bc.bos_siniflar && bc.bos_siniflar.length)
        ? (bc.bos_siniflar.join(' ve ') + ' sınıfında savunulabilir aday yok — boş bırakıldı.')
        : 'Bu bacakta bugün eşleşen aday bulunamadı.';
      html += '<div class="agent-empty-leg"><ion-icon name="remove-circle-outline"></ion-icon> ' + esc(emptyMsg) + '</div>';
    }

    // Value Betting Agent: açılır açıklama (Engin, 2 Kas 2026 gece)
    if (bc.kod === 'deger') {
      html += '<details class="agent-sozluk">' +
        '<summary><ion-icon name="help-circle-outline"></ion-icon> Value Betting nedir?</summary>' +
        '<ul><li>Pinnacle dünyanın en keskin bahis şirketi sayılır: kâr payı düşüktür ve kazanan oyuncuları sınırlamamasıyla bilinir; bu yüzden oranları maçın gerçek ihtimaline en yakın fiyat kabul edilir.</li><li>Agent, Pinnacle\'ın oranından kâr payını çıkarıp her seçimin adil ihtimalini bulur, sonra iddaa\'nın o anki oranıyla karşılaştırır.</li><li>Hesap: değer = adil ihtimal × iddaa oranı − 1. Örnek: Pinnacle bir tarafa %50 ihtimal veriyorsa adil oran 2,00\'dir; iddaa 2,10 veriyorsa değer +%5\'tir.</li><li>Öneri şartı: değer en az +%3, oran 1,20–4,00, maç başına tek seçim.</li><li>iddaa\'nın kâr payı yaklaşık %14 olduğu için çoğu seçimde Pinnacle\'ın adil fiyatının altında öder; aday çıkmayan günler normaldir, eşik indirilmez.</li><li>Bu değer uzun vadeli bir avantaj ölçüsüdür, tek maçın tutacağını göstermez; ne kadar işe yaradığını karnedeki "oranın beklediği" sütunu ölçer.</li></ul>' +
      '</details>';
    }

    // Futbol Bacağı için: Oyuncu notu & Göstergeler Sözlüğü
    if (bc.kod === 'futbol' || bc.no === 2) {
      if (bc.oyuncu_notu && String(bc.oyuncu_notu).trim() !== '') {
        html += '<div class="agent-empty-leg" style="margin-top:6px;"><ion-icon name="person-outline"></ion-icon> Oyuncu bahsi: ' + esc(bc.oyuncu_notu) + '</div>';
      }

      html += '<details class="agent-sozluk">' +
        '<summary><ion-icon name="help-circle-outline"></ion-icon> Göstergeler ne demek?</summary>' +
        '<ul>' +
          '<li><b>Tempo:</b> DataGaffer\'ın maç hızı puanı: iki takımın atak, şut ve pozisyon üretimi. Yüksek tempo, çok gollü maç demek.</li>' +
          '<li><b>Şut kalitesi (xGOT):</b> Kaleyi bulan şutların gol değeri. DataGaffer\'a göre golün en güçlü göstergesi; toplamı yüksek maçlar çok gollü bitiyor.</li>' +
          '<li><b>Gol beklentisi (xG):</b> Pozisyonların kalitesinden hesaplanan beklenen gol sayısı; şutun kaleyi bulup bulmadığına bakmaz.</li>' +
          '<li><b>Net pozisyon:</b> Gole çok yakın, büyük pozisyon sayısı (DataGaffer \'big chance\').</li>' +
          '<li><b>İsabetli şut:</b> Kaleyi bulan şut. Bir maçta toplamı yüksekse gol de yüksek geliyor.</li>' +
          '<li><b>Ev sahası gücü:</b> Takımın kendi sahasında ve deplasmanda ne kadar farklı oynadığı (DataGaffer venue puanı).</li>' +
        '</ul>' +
      '</details>';
    }

    // Hareket Bacağı için: Gecikme Notu, Oranı Düşenler / Yükselenler Tabloları & Yorumu
    if (bc.kod === 'hareket' || bc.no === 3) {
      html += '<div class="agent-delay-note">' +
        '<ion-icon name="information-circle-outline"></ion-icon>' +
        '<span>Oranlar iddaa\'nın kendi verisinden, her öneride ölçüm dakikasıyla; oynamadan önce güncel oranı yine kontrol et.</span>' +
      '</div>';

      var HT = d.hareket_tablo;
      if (HT && ((HT.dusenler && HT.dusenler.length) || (HT.yukselenler && HT.yukselenler.length))) {
        // Özet sayaç barı
        html += '<div class="hareket-ozet">' +
          '<div class="ho-item d"><span class="v">' + (HT.dusen_toplam || (HT.dusenler ? HT.dusenler.length : 0)) + '</span><span class="k">Düşen</span></div>' +
          '<div class="ho-item y"><span class="v">' + (HT.yukselen_toplam || (HT.yukselenler ? HT.yukselenler.length : 0)) + '</span><span class="k">Yükselen</span></div>' +
          (HT.son ? '<div class="ho-item"><span class="v">' + esc(HT.son) + '</span><span class="k">Ölçüm</span></div>' : '') +
        '</div>';

        // Eşik açıklaması açılır kutuda (Engin, 2 Kas 2026 gece)
        if (HT.aciklama || HT.tablo_filtresi) {
          html += '<details class="agent-sozluk">' +
            '<summary><ion-icon name="help-circle-outline"></ion-icon> Macau Öneri Eşiği</summary><ul>' +
            (HT.aciklama ? '<li>' + esc(HT.aciklama) + '</li>' : '') +
            (HT.tablo_filtresi ? '<li>' + esc(HT.tablo_filtresi) + '</li>' : '') +
          '</ul></details>';
        }

        // Oranı Düşenler Tablosu
        if (HT.dusenler && HT.dusenler.length > 0) {
          html += '<details class="agent-tbl-acilir"><summary class="tbl-baslik d"><span class="tbl-dot"></span> ORANI DÜŞENLER <span class="tbl-cnt">(' + HT.dusenler.length + ')</span><ion-icon name="chevron-down-outline" class="tbl-chev"></ion-icon></summary>' +
            '<div class="agent-table-wrap">' +
              '<table class="agent-table table-movement">' +
                '<thead>' +
                  '<tr>' +
                    '<th>Maç</th>' +
                    '<th>Saat</th>' +
                    '<th>Seçim</th>' +
                    '<th>Açılış → Şimdi</th>' +
                    '<th style="text-align:center">%</th>' +
                    '<th>Gün Zirvesi</th>' +
                    '<th>Sınıf</th>' +
                    '<th style="text-align:right">Durum</th>' +
                  '</tr>' +
                '</thead>' +
                '<tbody>';
          HT.dusenler.forEach(function(x) {
            var degVal = Number(x.degisim || 0);
            var degStr = (degVal > 0 ? '+' : '') + degVal.toFixed(1).replace('.', ',') + '%';
            var z = x.zirve_ayri
              ? ((x.zirve > 0 ? '+' : '') + Number(x.zirve).toFixed(1).replace('.', ',') + '% @' + x.zirve_saat)
              : 'zirve = şimdi';
            var stCls = (x.durum || '').toLowerCase().replace(/\s+/g, '-');
            var snCls = (x.sinif || '').toLowerCase().replace('\u0307', '');
            html += '<tr>' +
              '<td class="team-col"><b>' + esc(x.mac) + '</b></td>' +
              '<td class="num-col mono-text">' + esc(x.kickoff || '') + '</td>' +
              '<td class="pick-col"><b>' + esc(x.secim) + '</b></td>' +
              '<td class="num-col mono-text">' + esc(x.acilis || '—') + ' → <b>' + esc(x.simdi || '—') + '</b></td>' +
              '<td class="pct-col" style="text-align:center"><span class="pct-badge d">' + degStr + '</span></td>' +
              '<td class="num-col mono-text" style="font-size:11px;color:#8fa2c7;">' + esc(z) + '</td>' +
              '<td><span class="agent-badge sinif-' + snCls + '">' + esc(x.sinif || '') + '</span></td>' +
              '<td style="text-align:right"><span class="status-pill ' + stCls + '">' + esc(x.durum || '') + '</span></td>' +
            '</tr>';
          });
          html += '</tbody></table></div></details>';   // 15'lik liste açılır (2 Kas 2026 gece)
        }

        // Oranı Yükselenler Tablosu
        if (HT.yukselenler && HT.yukselenler.length > 0) {
          html += '<details class="agent-tbl-acilir"><summary class="tbl-baslik y"><span class="tbl-dot"></span> ORANI YÜKSELENLER <span class="tbl-cnt">(' + HT.yukselenler.length + ')</span><ion-icon name="chevron-down-outline" class="tbl-chev"></ion-icon></summary>' +
            '<div class="agent-table-wrap">' +
              '<table class="agent-table table-movement">' +
                '<thead>' +
                  '<tr>' +
                    '<th>Maç</th>' +
                    '<th>Saat</th>' +
                    '<th>Seçim</th>' +
                    '<th>Açılış → Şimdi</th>' +
                    '<th style="text-align:center">%</th>' +
                    '<th>Gün Zirvesi</th>' +
                    '<th>Sınıf</th>' +
                    '<th style="text-align:right">Durum</th>' +
                  '</tr>' +
                '</thead>' +
                '<tbody>';
          HT.yukselenler.forEach(function(x) {
            var degVal = Number(x.degisim || 0);
            var degStr = (degVal > 0 ? '+' : '') + degVal.toFixed(1).replace('.', ',') + '%';
            var z = x.zirve_ayri
              ? ((x.zirve > 0 ? '+' : '') + Number(x.zirve).toFixed(1).replace('.', ',') + '% @' + x.zirve_saat)
              : 'zirve = şimdi';
            var stCls = (x.durum || '').toLowerCase().replace(/\s+/g, '-');
            var snCls = (x.sinif || '').toLowerCase().replace('\u0307', '');
            html += '<tr>' +
              '<td class="team-col"><b>' + esc(x.mac) + '</b></td>' +
              '<td class="num-col mono-text">' + esc(x.kickoff || '') + '</td>' +
              '<td class="pick-col"><b>' + esc(x.secim) + '</b></td>' +
              '<td class="num-col mono-text">' + esc(x.acilis || '—') + ' → <b>' + esc(x.simdi || '—') + '</b></td>' +
              '<td class="pct-col" style="text-align:center"><span class="pct-badge y">' + degStr + '</span></td>' +
              '<td class="num-col mono-text" style="font-size:11px;color:#8fa2c7;">' + esc(z) + '</td>' +
              '<td><span class="agent-badge sinif-' + snCls + '">' + esc(x.sinif || '') + '</span></td>' +
              '<td style="text-align:right"><span class="status-pill ' + stCls + '">' + esc(x.durum || '') + '</span></td>' +
            '</tr>';
          });
          html += '</tbody></table></div></details>';   // 15'lik liste açılır (2 Kas 2026 gece)
        }
      }

      // Günün En İyi / İkinci Hareketi (Engin kararı, 17 Eyl 2026)
      var adayKaynak = (bc.oneriler && bc.oneriler.some(function(x) { return x.puan != null; }))
        ? bc.oneriler
        : ((d.hareket_tablo && d.hareket_tablo.adaylar && d.hareket_tablo.adaylar.length)
            ? d.hareket_tablo.adaylar
            : ((d.hareket_tablo && d.hareket_tablo.dusenler) ? d.hareket_tablo.dusenler : []));
      var acikHareket = adayKaynak.filter(function(x) { return x.puan != null; }).slice().sort(function(x, y) { return Number(y.puan) - Number(x.puan); });
      if (acikHareket.length > 0) {
        html += '<div class="agent-top-movements">';
        var topRanks = [
          { title: "Pencerenin En İyi Hareketi", rankClass: "rank-1", icon: "trophy", item: acikHareket[0] },
          { title: "Pencerenin En İyi İkinci Hareketi", rankClass: "rank-2", icon: "medal", item: acikHareket[1] }
        ];
        topRanks.forEach(function(r) {
          var x = r.item;
          if (!x) return;
          var rawOdd = (x.oran !== null && x.oran !== undefined && !isNaN(x.oran)) ? x.oran : x.simdi;
          var oddFormatted = (rawOdd !== null && rawOdd !== undefined && !isNaN(rawOdd)) ? '@' + Number(rawOdd).toFixed(2) : '';
          var pFormatted = '+' + Number(x.puan).toFixed(1).replace('.', ',') + 'p';
          var olcumVal = x.olcum || x.cekim;
          var olcumFormatted = olcumVal ? ' · ölçüm ' + esc(olcumVal) : '';
          var hizText = x.hiz ? ' ' + esc(x.hiz) : '';
          var timePart = x.kickoff_trt ? ' <span class="atm-time">· ' + esc(x.kickoff_trt) + '</span>' : '';
          html += '<div class="atm-item ' + r.rankClass + '">' +
            '<div class="atm-badge"><ion-icon name="' + r.icon + '"></ion-icon> ' + esc(r.title) + '</div>' +
            '<div class="atm-row">' +
              '<span class="atm-match"><b>' + esc(x.mac) + '</b>' + timePart + '</span>' +
              '<span class="atm-pick">' + esc(x.kisa || x.secim) + ' <b>' + oddFormatted + '</b></span>' +
              '<span class="atm-puan">' + pFormatted + hizText + olcumFormatted + '</span>' +
            '</div>' +
          '</div>';
        });
        html += '</div>';
      }

      // Piyasa Hareketleri Değerlendirmesi (hareket_yorum) — 2 Kas 2026 gece KALDIRILDI (Engin).
    }

    html += '</div>';
  });
  html += '</div>';

  // 4. DataGaffer %100 Tablosu
  if (d.datagaffer_100 && d.datagaffer_100.kayitlar && d.datagaffer_100.kayitlar.length) {
    var dg = d.datagaffer_100;
    html += '<div class="agent-section">' +
      '<div class="agent-section-head">' +
        '<h3><ion-icon name="stats-chart-outline"></ion-icon> DataGaffer %100</h3>' +
        '<span class="sec-sub">Bacaklardan bağımsız tam isabet serileri</span>' +
      '</div>' +
      (dg.aciklama ? '<div class="agent-info-box">' + esc(dg.aciklama) + '</div>' : '') +
      '<div class="agent-table-wrap">' +
        '<table class="agent-table">' +
          '<thead>' +
            '<tr>' +
              '<th>Takım</th>' +
              '<th>Seçim</th>' +
              '<th style="text-align:center">%</th>' +
              '<th style="text-align:center">Örnek</th>' +
              '<th style="text-align:right">Ligimizde</th>' +
            '</tr>' +
          '</thead>' +
          '<tbody>';

    dg.kayitlar.forEach(function(r) {
      html += '<tr class="' + (r.bizim_ligimizde ? 'is-allowed-league' : '') + '">' +
        '<td class="team-col"><b>' + esc(r.takim) + '</b></td>' +
        '<td class="pick-col">' + esc(r.secim || r.market || '') + '</td>' +
        '<td class="pct-col" style="text-align:center"><span class="dg-pct-badge">' + (typeof r.yuzde === 'number' ? r.yuzde + '%' : String(r.yuzde || '—')) + '</span></td>' +
        '<td class="sample-col mono-text" style="text-align:center">' + esc(r.orneklem || r.count || '') + '</td>' +
        '<td class="league-col" style="text-align:right">' +
          (r.bizim_ligimizde ? '<span class="tag-yes">EVET</span>' : '<span class="tag-no">—</span>') +
        '</td>' +
      '</tr>';
    });

    html += '</tbody></table></div></div>';
  }

  // 5. DG Top Picks Tablosu (varsa)
  if (d.dg_top_picks && d.dg_top_picks.kayitlar && d.dg_top_picks.kayitlar.length > 0) {
    var TP = d.dg_top_picks;
    html += '<div class="agent-section">' +
      '<div class="agent-section-head">' +
        '<h3><ion-icon name="star-outline"></ion-icon> DG Top Picks</h3>' +
        '<span class="sec-sub">Model olasılık & fiyat avantajı (edge)</span>' +
      '</div>';
    html += '<div class="agent-table-wrap">' +
      '<table class="agent-table table-dg-picks">' +
        '<thead>' +
          '<tr>' +
            '<th>Maç</th>' +
            '<th>DG Seçimi</th>' +
            '<th style="text-align:center">DG Olasılığı</th>' +
            '<th style="text-align:center">Fiyat Farkı</th>' +
            '<th style="text-align:right">Elit</th>' +
          '</tr>' +
        '</thead>' +
        '<tbody>';
    TP.kayitlar.forEach(function(k) {
      var edgeVal = Number(k.edge || 0);
      var edgeStr = (edgeVal > 0 ? '+' : '') + edgeVal + '%';
      html += '<tr class="' + (k.elit ? 'is-elite-pick' : '') + '">' +
        '<td class="team-col"><b>' + esc(k.mac) + '</b></td>' +
        '<td class="pick-col"><b>' + esc(k.secim) + '</b></td>' +
        '<td class="pct-col mono-text" style="text-align:center">%' + esc(k.sim) + '</td>' +
        '<td class="num-col mono-text" style="text-align:center"><span class="edge-badge ' + (edgeVal > 0 ? 'pos' : '') + '">' + edgeStr + '</span></td>' +
        '<td style="text-align:right">' +
          (k.elit ? '<span class="elite-star" title="Elit Aday">★ ELİT</span>' : '<span class="tag-no">—</span>') +
        '</td>' +
      '</tr>';
    });
    html += '</tbody></table></div>';
    if (TP['not']) {
      html += '<div class="agent-empty-leg" style="margin-top:6px;">ℹ️ ' + esc(TP['not']) + '</div>';
    }
    html += '</div>';
  }

  // 6a. Dünün Karnesi (Engin, 19 Ara 2026) — önceki günün önerileri tek tek, sabahın ilk turunda yenilenir
  var dun = d.karne && d.karne.dun;
  if (dun && dun.satirlar && dun.satirlar.length) {
    html += '<div class="agent-section">' +
      '<div class="agent-section-head">' +
        '<h3><ion-icon name="calendar-outline"></ion-icon> Dünün Karnesi</h3>' +
        '<span class="sec-sub">' + esc(formatTrDate(dun.tarih)) + '</span>' +
      '</div>' +
      '<div class="agent-karne-list">';
    dun.satirlar.forEach(function(s) {
      html += '<div class="agent-karne-row">' +
        '<div class="ak-row-top">' +
          '<span class="ak-name">' + esc(s.ad) + '</span>' +
          '<span class="ak-rate">' + (s.tuttu || 0) + '/' + (s.kapanan || 0) + '</span>' +
        '</div>';
      (s.oneriler || []).forEach(function(b) {
        var cls = b.sonuc === 'W' ? 'w' : (b.sonuc === 'L' ? 'l' : '');
        html += '<div class="ak-dun">' +
          '<span class="ak-dun-im ' + cls + '">' + (cls === 'w' ? '✓' : (cls === 'l' ? '✗' : '·')) + '</span>' +
          '<span class="ak-dun-mac">' + esc(b.mac) + '</span>' +
          '<span class="ak-dun-sec">' + esc(b.kisa) + ' @' + Number(b.oran).toFixed(2) + '</span>' +
          '<span class="ak-dun-skor">' + esc(b.skor || (b.sonuc ? '' : 'bekliyor')) + '</span>' +
        '</div>';
      });
      html += '</div>';
    });
    html += '</div></div>';
  }

  // 6. Başarı Karnesi (Sınıf kırılımlarıyla birlikte)
  if (d.karne && d.karne.satirlar && d.karne.satirlar.length) {
    var kr = d.karne;
    html += '<div class="agent-section">' +
      '<div class="agent-section-head">' +
        '<h3><ion-icon name="ribbon-outline"></ion-icon> Başarı Karnesi</h3>' +
        '<span class="sec-sub">Ölçü: ' + esc(kr.olcu || 'isabet oranı') + '</span>' +
      '</div>' +
      '<div class="agent-karne-list">';

    kr.satirlar.forEach(function(s) {
      var pct = s.isabet !== null && s.isabet !== undefined ? Number(s.isabet) : null;
      var pctStr = pct !== null ? '%' + pct.toFixed(0) : '—';
      var isHigh = pct !== null && pct >= 50;

      var nameIcon = '';
      if (s.ad.indexOf('Oyuncu') !== -1) {
        nameIcon = '<ion-icon name="person-outline" class="ak-icon-player"></ion-icon> ';
      } else if (s.ad.indexOf('Meşin') !== -1) {
        nameIcon = '<ion-icon name="football-outline" class="ak-icon-ball"></ion-icon> ';
      } else if (s.ad.indexOf('Günlük Agent') !== -1) {
        nameIcon = '<ion-icon name="sparkles-outline" class="ak-icon-ball"></ion-icon> ';
      } else if (s.ad.indexOf('Macau') !== -1) {
        nameIcon = '<ion-icon name="trending-down-outline" class="ak-icon-macau"></ion-icon> ';
      } else if (s.ad.indexOf('Value Betting') !== -1) {   // 2 Kas 2026 gece
        nameIcon = '<ion-icon name="diamond-outline" class="ak-icon-value"></ion-icon> ';
      } else if (s.ad.indexOf('futbolapexx') !== -1) {     // 2 Kas 2026 gece — dış kaynak
        nameIcon = '<ion-icon name="logo-x" class="ak-icon-x"></ion-icon> ';
      } else if (s.ad.indexOf('DataGaffer') !== -1) {
        nameIcon = '<ion-icon name="stats-chart-outline" class="ak-icon-dg"></ion-icon> ';
      }

      var classesBreakdownHtml = '';
      if (s.siniflar) {
        var parca = Object.keys(s.siniflar).map(function(sn) {
          var obj = s.siniflar[sn] || {};
          var kp = obj.kapanan || 0, tt = obj.tuttu || 0;
          return '<span>' + esc(sn) + (kp ? ' <b>%' + Math.round(100 * tt / kp) + '</b> (' + tt + '/' + kp + ')' : ' —') + '</span>';
        });
        if (parca.length) {
          classesBreakdownHtml = '<div class="ak-row-classes">' + parca.join('') + '</div>';
        }
      }

      var isPlayerRow = s.ad.indexOf('Oyuncu') !== -1;
      html += '<div class="agent-karne-row' + (isPlayerRow ? ' is-player-row' : '') + '">' +
        '<div class="ak-row-top">' +
          '<span class="ak-name">' + nameIcon + esc(s.ad) + '</span>' +
          '<span class="ak-rate ' + (isHigh ? 'rate-good' : '') + '">' + pctStr + '</span>' +
        '</div>' +
        '<div class="ak-bar-track">' +
          '<div class="ak-bar-fill ' + (isHigh ? 'fill-good' : '') + '" style="width:' + (pct || 0) + '%"></div>' +
        '</div>' +
        '<div class="ak-row-bot">' +
          '<span>Kapanan: <b>' + (s.kapanan || 0) + '</b></span>' +
          '<span>Tutan: <b>' + (s.tuttu || 0) + '</b></span>' +
          '<span>Açık: <b>' + (s.acik || 0) + '</b></span>' +
        '</div>' +
        classesBreakdownHtml +
      '</div>';
    });

    html += '</div>';

    if (kr.not || kr.uyari) {
      html += '<div class="agent-karne-footer">';
      if (kr.not) html += '<p class="ak-footer-line">ℹ️ ' + esc(kr.not) + '</p>';
      if (kr.uyari) html += '<p class="ak-footer-line warn">⚠️ ' + esc(kr.uyari) + '</p>';
      html += '</div>';
    }

    html += '</div>';
  }

  // 7. Açık Sorular (varsa)
  if (d.acik_sorular && d.acik_sorular.length) {
    html += '<div class="agent-section">' +
      '<div class="agent-section-head">' +
        '<h3><ion-icon name="help-circle-outline"></ion-icon> Açık Sorular</h3>' +
        '<span class="sec-sub">Karar Bekleyen Konular</span>' +
      '</div>' +
      '<div class="agent-questions-list">';

    d.acik_sorular.forEach(function(q) {
      html += '<div class="agent-q-card">' +
        '<strong>' + esc(q.konu) + '</strong>' +
        '<p>' + esc(q.detay) + '</p>' +
      '</div>';
    });

    html += '</div></div>';
  }

  // 8. Alt Bilgi
  html += '<div class="agent-footer-note">' +
    '<span>Veri kaynağı: <code>agent-onerileri/kasa.json</code> · Sürüm ' + esc(d.surum || '2.0') + '</span>' +
  '</div>';

  container.innerHTML = html;

  // "Önerilere Ekle (AI)" butonları
  container.querySelectorAll('.agent-share-btn').forEach(function(btn) {
    btn.onclick = function() {
      var key = btn.dataset.key;
      var b = AGENT_BETS_MAP[key];
      if (b) postAgentBetToProposals(b, btn);
    };
  });

  // "Kupona/Sepete Ekle" butonları
  container.querySelectorAll('.agent-basket-btn, .agent-cart-btn').forEach(function(btn) {
    btn.onclick = function() {
      var key = btn.dataset.key;
      var b = AGENT_BETS_MAP[key];
      if (b) addAgentBetToBasket(b);
    };
  });

  // Yenile butonu
  var rfBtn = document.getElementById('btnRefreshAgentReport');
  if (rfBtn) {
    rfBtn.onclick = function() {
      loadAgentReport(true);
    };
  }
}

async function loadAgentReport(forceRefresh) {
  var container = document.getElementById('agentReportContainer');

  // 1. Stale-While-Revalidate: Eğer hafızada zaten veri varsa 0ms'de hemen göster
  if (AGENT_REPORT_DATA && container) {
    renderAgentReport(AGENT_REPORT_DATA);
  } else if (!AGENT_REPORT_DATA && container) {
    container.innerHTML = '<div class="empty-state">' +
      '<ion-icon name="sparkles-outline" class="pulse-icon"></ion-icon>' +
      '<p>AI Önerileri raporu getiriliyor…</p>' +
    '</div>';
  }

  // Eğer zaten aktif bir ağ isteği sürüyorsa mükerrer istek atma
  if (AGENT_REPORT_LOADING) return;
  AGENT_REPORT_LOADING = true;

  // 2. Her açılışta ve her tab geçişinde en son güncel kasa.json'ı çek (?t= cache-buster ile)
  var timestamp = Date.now();
  var paths = [
    'agent-onerileri/kasa.json?t=' + timestamp,
    './agent-onerileri/kasa.json?t=' + timestamp,
    '../agent-onerileri/kasa.json?t=' + timestamp
  ];

  var data = null;
  for (var i = 0; i < paths.length; i++) {
    try {
      var res = await fetch(paths[i], { cache: 'no-store' });
      if (res.ok) {
        data = await res.json();
        if (data && data.bacaklar) break;
      }
    } catch (e) {
      // Bir sonraki yolu dene
    }
  }

  AGENT_REPORT_LOADING = false;

  if (data && data.bacaklar) {
    AGENT_REPORT_DATA = data;
    if (container) {
      renderAgentReport(data);
    }
    if (data.grup) {   // Agent yorumu ve kisi karnesi (24 Ara 2026)
      try { renderProps(); } catch (e) {}
      try { if (typeof renderGrupKarne === 'function') renderGrupKarne(); } catch (e) {}
    }
  } else if (!AGENT_REPORT_DATA && container) {
    console.warn('Agent raporu yüklenemedi');
    container.innerHTML = '<div class="empty-state">' +
      '<ion-icon name="alert-circle-outline"></ion-icon>' +
      '<p>Agent raporu dosyası (kasa.json) henüz yüklenemedi.</p>' +
      '<button type="button" class="btn tiny primary" onclick="loadAgentReport(true)">Tekrar Dene</button>' +
    '</div>';
  }
}

/* =================== [MODULE: nav.js] =================== */
"use strict";
/* ============ NAV / INIT ============ */
function switchTab(t){
  trackEvent('tab_view', t);
  ['props','build','coupons','ai-props','stats','settings'].forEach(function(x){
    var el=document.getElementById('tab-'+x);
    if(el)el.style.display=x===t?'':'none';
  });
  document.querySelectorAll('ion-tab-button').forEach(function(b){
    if(b.tab===t)b.setAttribute('selected','true');
    else b.removeAttribute('selected');
  });
  if(t==='ai-props'){
    loadAgentReport();
  }
  if(t==='stats'){
    renderStats();
  }
  if(t==='props'){
    renderProps();
    maybeSyncProposalOdds(false);
  }
  if(t==='coupons')refreshData().then(maybeFetchLive);
  if(t==='build'){
    if(typeof renderLeagueChips==='function')renderLeagueChips();
    if(typeof renderMatches==='function')renderMatches();
    loadAiPredictions();
    if(typeof fetchEvents==='function')fetchEvents();
  }
  if(t==='settings')renderSettings();
  renderBuilder();
}
document.querySelectorAll('ion-tab-button').forEach(function(b){
  b.addEventListener('click',function(ev){ev.preventDefault();switchTab(b.tab);});
});
document.querySelectorAll('.dayf').forEach(function(b){b.onclick=function(){dayFilter=b.dataset.day;document.querySelectorAll('.dayf').forEach(function(x){x.classList.toggle('on',x===b);});renderMatches();renderProposeQuota();};});
document.querySelectorAll('.pdf').forEach(function(b){b.onclick=function(){
  propDayFilter=b.dataset.pdf||'all';
  document.querySelectorAll('.pdf').forEach(function(x){x.classList.toggle('on',x===b);});
  renderProps();
};});
(function(){
  var bBtn=document.getElementById('propBFilter');
  if(!bBtn)return;
  bBtn.onclick=function(){
    propBFilter=!propBFilter;
    bBtn.classList.toggle('on',propBFilter);
    bBtn.setAttribute('aria-pressed',propBFilter?'true':'false');
    renderProps();
  };
})();
document.getElementById('popChip').onclick=function(){popSort=!popSort;this.classList.toggle('on',popSort);if(popSort){specMode=false;document.getElementById('specChip').classList.remove('on');}renderLeagueChips();renderMatches();};
document.getElementById('specChip').onclick=function(){specMode=!specMode;this.classList.toggle('on',specMode);if(specMode){popSort=false;document.getElementById('popChip').classList.remove('on');}renderLeagueChips();renderMatches();};
var btnToggleAllLeagues=document.getElementById('btnToggleAllLeagues');
if(btnToggleAllLeagues){
  btnToggleAllLeagues.onclick=function(){
    var secs=[].slice.call(document.querySelectorAll('#matchList .league-sec'));
    var allCollapsed=secs.every(function(s){return s.classList.contains('collapsed');});
    secs.forEach(function(s){
      if(allCollapsed)s.classList.remove('collapsed');
      else s.classList.add('collapsed');
    });
    btnToggleAllLeagues.textContent=allCollapsed?'Tümünü Kapat':'Tümünü Aç';
  };
}
document.getElementById('searchBox').oninput=function(e){searchQ=e.target.value.trim();renderMatches();};
document.getElementById('btnFetch').onclick = function() {
  fetchEvents();
  loadAiPredictions();
};
var btnAiBuild = document.getElementById('btnRefreshAiBuild');
if (btnAiBuild) btnAiBuild.onclick = function() { loadAiPredictions(); };
var btnAllAiBuild = document.getElementById('btnPostAllAiBuild');
if (btnAllAiBuild) btnAllAiBuild.onclick = function() { postAllAiPredictionsToProposals(); };
document.getElementById('btnRefresh').onclick=function(){
  refreshData().then(function(){return maybeSyncProposalOdds(true);});
};

/* =================== [MODULE: ai.js] =================== */
"use strict";
/* ============ AI PREDICTIONS SYSTEM ============ */
var AI_FEATURE_ENABLED = false; // Kapatıldı
var AI_PREDICTIONS = [];

/** Sadece bugünün (henüz başlamamış) izinli lig maçları */
function todayAiEvents() {
  var t = todayStr();
  return (EV || []).filter(function(e) {
    if (!e || isDailyComp(e.ci)) return false;
    if (!isAllowedLeague(e.ci)) return false;
    if (e.d * 1000 <= Date.now()) return false;
    if (evDate(e) !== t) return false;
    return true;
  });
}

function aiMsPick(e) {
  var outs = (e.ms && e.ms.o) ? e.ms.o.slice() : [];
  if (!outs.length) return null;
  var byNo = {};
  outs.forEach(function(o) { byNo[o.no] = o; });
  var o1 = byNo[1], oX = byNo[2], o2 = byNo[3];
  var cands = [];
  if (o1) cands.push({ side: '1', o: o1, label: formatPickName(o1.n, '') || 'MS 1' });
  if (oX) cands.push({ side: 'X', o: oX, label: formatPickName(oX.n, '') || 'MS X' });
  if (o2) cands.push({ side: '2', o: o2, label: formatPickName(o2.n, '') || 'MS 2' });
  if (!cands.length) {
    // no numarası beklenenden farklıysa en düşük oranı al
    var sorted = outs.slice().sort(function(a, b) { return Number(a.odd) - Number(b.odd); });
    var lowest = sorted[0];
    return {
      market: 'Maç Sonucu',
      pick: formatPickName(lowest.n, '') || 'MS',
      odd: Number(lowest.odd) || 1.8,
      mktI: e.ms.i,
      no: lowest.no,
      style: 'ms',
      side: '1'
    };
  }
  cands.sort(function(a, b) { return Number(a.o.odd) - Number(b.o.odd); });
  var best = cands[0];
  return {
    market: 'Maç Sonucu',
    pick: best.label,
    odd: Number(best.o.odd) || 1.8,
    mktI: e.ms.i,
    no: best.o.no,
    style: 'ms',
    side: best.side
  };
}

function aiReasoningFor(e, pick) {
  var home = e.hn || 'Ev sahibi';
  var away = e.an || 'Deplasman';
  var pp = e.pp != null ? Number(e.pp) : null;
  var odd = pick.odd || 1.8;
  var rnd = (e.i || 0) % 5;

  if (pick.side === '1') {
    var home1Templates = [
      home + ' kendi sahasında son dönemde üstün performans sergiliyor. İç saha avantajı ve oran dengesi değerli.',
      'Oranlar ' + home + ' lehine şekilleniyor ('+fmtOdd(odd)+'). Ev sahibi baskıyla galibiyete yakın.',
      home + ' bu sezon evinde güçlü. Rakibin deplasman form grafiği düşük, ev sahibi öne çıkıyor.',
      pp != null && pp >= 50 ? 'Bültende %'+pp+' oynanma oranıyla '+home+' büyük ilgi görüyor. Kalabalık ev sahibinde.' : home + ' ev avantajı ve son maç performansıyla favori konumda.',
      home + ' takım kadrosu ve form açısından rakibine göre avantajlı. İç saha galibiyeti değerli.'
    ];
    return home1Templates[rnd];
  }

  if (pick.side === '2') {
    var away2Templates = [
      away + ' deplasmanda etkili oynuyor. Bugünkü oranlar ('+fmtOdd(odd)+') değer bahsi fırsatı sunuyor.',
      'Konuk takım ' + away + ' son deplasmanlarında başarılı. Ev sahibinin formsuzluğu avantaj.',
      away + ' zorlu deplasmanda bile sonuç alabilecek kadro derinliğine sahip. Değer oranı mevcut.',
      away + ' takımı rakibine karşı geçmişte iyi sonuçlar aldı. Deplasman galibiyeti için cazip oran.',
      'Oranlar dengeli görünse de ' + away + ' deplasmanda sürpriz yapabilecek formda.'
    ];
    return away2Templates[rnd];
  }

  if (pick.side === 'X') {
    var drawTemplates = [
      home + ' ile ' + away + ' arasında güç dengesi var. Beraberlik ihtimali yüksek ve oran ('+fmtOdd(odd)+') değerli.',
      'Her iki takım da son maçlarda istikrarsız. Düşük gollü beraberlik senaryosu güçlü.',
      'Oranlar ev sahibi lehine ama ' + away + ' defansif güçlü. Beraberlik sürprizi olası.',
      home + ' – ' + away + ' karşılaşmasında geçmiş maçlar beraberlik eğilimli. Değerli X.',
      'Takımlar arasında net bir favori yok. Taktiksel maç, beraberlik en mantıklı tercih.'
    ];
    return drawTemplates[rnd];
  }

  var defaultTemplates = [
    home + ' – ' + away + ' maçında oran analizi ve form değerlendirmesi sonucu bu tercih öne çıkıyor.',
    'Güncel oranlar ve takım performansları değerlendirildiğinde bu seçim mantıklı görünüyor.',
    'Bülten analizi ve istatistikler doğrultusunda hesaplanan değer bahsi önerisi.'
  ];
  return defaultTemplates[rnd % 3];
}

function buildAiPredictionsFromToday() {
  var list = todayAiEvents().filter(function(e) { return e.ms && e.ms.o && e.ms.o.length; });
  list.sort(function(a, b) {
    var pa = a.pp != null ? Number(a.pp) : -1;
    var pb = b.pp != null ? Number(b.pp) : -1;
    if (pb !== pa) return pb - pa;
    return a.d - b.d;
  });
  var out = [];
  var usedSides = {};
  // 1. tur: çeşitlilik
  for (var i = 0; i < list.length && out.length < 4; i++) {
    var e = list[i];
    var pick = aiMsPick(e);
    if (!pick) continue;
    if (usedSides[pick.side]) continue;
    usedSides[pick.side] = 1;
    var conf = 82 + Math.min(10, out.length * 2);
    if (e.pp != null) conf = Math.min(94, Math.max(78, Math.round(60 + Number(e.pp) * 0.3)));
    out.push({
      id: 'ai-' + todayStr() + '-' + e.i,
      event_id: e.i,
      match: (e.hn || '') + ' – ' + (e.an || ''),
      league: allowedLeagueLabel(e.ci),
      market: pick.market,
      pick: pick.pick,
      odd: pick.odd,
      confidence: conf,
      confidence_stars: conf >= 90 ? 5 : 4,
      reasoning: aiReasoningFor(e, pick),
      ko: e.d,
      mktI: pick.mktI,
      no: pick.no
    });
  }
  // 2. tur: kalan slotları doldur
  for (var j = 0; j < list.length && out.length < 4; j++) {
    var e2 = list[j];
    if (out.some(function(x) { return Number(x.event_id) === Number(e2.i); })) continue;
    var pick2 = aiMsPick(e2);
    if (!pick2) continue;
    var conf2 = 80 + out.length;
    if (e2.pp != null) conf2 = Math.min(92, Math.max(76, Math.round(58 + Number(e2.pp) * 0.28)));
    out.push({
      id: 'ai-' + todayStr() + '-' + e2.i,
      event_id: e2.i,
      match: (e2.hn || '') + ' – ' + (e2.an || ''),
      league: allowedLeagueLabel(e2.ci),
      market: pick2.market,
      pick: pick2.pick,
      odd: pick2.odd,
      confidence: conf2,
      confidence_stars: conf2 >= 90 ? 5 : 4,
      reasoning: aiReasoningFor(e2, pick2),
      ko: e2.d,
      mktI: pick2.mktI,
      no: pick2.no
    });
  }
  return out;
}

function mapSupabaseAiPrediction(row) {
  var comment = String(row.comment || '');
  var confMatch = comment.match(/%(\d+)\s*Güven/);
  var confidence = confMatch ? Number(confMatch[1]) : 85;
  var reasoning = comment
    .replace(/^🤖\s*Clasura AI(\s*Analizi)?\s*(\(%\d+\s*Güven\))?:\s*/i, '')
    .trim();
  return {
    id: String(row.id),
    event_id: row.event_id || null,
    match: row.match,
    league: row.league || '',
    market: row.market || 'Maç Sonucu',
    pick: row.pick,
    odd: Number(row.odd) || 1.8,
    initialOdd: Number(row.initial_odd != null ? row.initial_odd : row.odd) || 1.8,
    confidence: confidence,
    confidence_stars: confidence >= 90 ? 5 : 4,
    reasoning: reasoning || comment || 'Clasura AI günlük analizi.',
    ko: row.ko || null,
    mktI: row.mkt_i || null,
    no: row.no || null
  };
}

function applyLocalAiFallback() {
  var widget = document.getElementById('aiPredictionsWidgetBuild');
  AI_PREDICTIONS = [];
  if (widget) widget.style.setProperty('display', 'none', 'important');
  syncAiPagerChrome();
}

var _loadingAiPredictions = false;
function loadAiPredictions() {
  if (_loadingAiPredictions) return;
  var widget = document.getElementById('aiPredictionsWidgetBuild');
  if (widget) widget.style.setProperty('display', 'none', 'important');
  if (!AI_FEATURE_ENABLED) {
    applyLocalAiFallback();
    return;
  }
  var container = document.getElementById('aiPredictionsListBuild');
  if (!container) return;
  _loadingAiPredictions = true;
  var day = todayStr();
  var q = 'proposals?date=eq.' + encodeURIComponent(day)
    + '&by_name=in.(' + encodeURIComponent('"🤖 CLASURA AI","🤖 Clasura AI"') + ')'
    + '&select=*'
    + '&order=created_at.desc&limit=8';

  sbFetch(q).then(function(rows) {
    var list = (rows || []).map(mapSupabaseAiPrediction).filter(function(p) {
      if (!p.match || !p.pick) return false;
      if (p.ko && Number(p.ko) * 1000 <= Date.now()) return false;
      return true;
    }).slice(0, 4);

    if (!list.length) {
      applyLocalAiFallback();
      return;
    }

    // 1. Veritabanındaki tahminlerle anında kartı göster (bloklama olmasın)
    AI_PREDICTIONS = list;
    renderAiPredictions();

    // 2. Canlı bülten oranlarını arka planda çekip güncelle
    syncAiOddsFromLive(list).then(function(synced) {
      if (synced && synced.length) {
        AI_PREDICTIONS = synced;
        renderAiPredictions();
      }
    }).catch(function() {});

    if (!APP.aiOddsPeriodicTimer) {
      APP.aiOddsPeriodicTimer = setInterval(function() {
        if (AI_PREDICTIONS && AI_PREDICTIONS.length) {
          syncAiOddsFromLive(AI_PREDICTIONS).then(function(synced) {
            if (synced && synced.length) {
              AI_PREDICTIONS = synced;
              renderAiPredictions();
            }
          }).catch(function() {});
        }
      }, 60000);
    }
  }).catch(function(err) {
    console.warn('AI predictions fetch error:', err);
    applyLocalAiFallback();
  }).finally(function() {
    _loadingAiPredictions = false;
  });
}

function syncAiOddsFromLive(list) {
  if (!list || !list.length) return Promise.resolve(list);
  
  // 1. Önce sayfadaki canlı bülten kartlarından (EV) oranları birebir eşleştir
  var evList = (typeof EV !== 'undefined' && EV && EV.length) ? EV : [];
  
  var updated = list.map(function(p) {
    var eventId = Number(p.event_id);
    var liveEv = evList.find(function(x) { return Number(x.i) === eventId; });
    
    if (liveEv && liveEv.ms && liveEv.ms.o && liveEv.ms.o.length) {
      var targetPick = String(p.pick || '').trim().toLocaleUpperCase('tr');
      var matchedOdd = null;
      var matchedMktI = liveEv.ms.i;
      var matchedNo = null;

      liveEv.ms.o.forEach(function(o, idx) {
        var oName = String(o.n || (idx === 0 ? '1' : (idx === 1 ? '0' : '2'))).trim().toLocaleUpperCase('tr');
        var noVal = o.no || (idx + 1);
        if ((targetPick === 'MS 1' || targetPick === '1') && (oName === '1' || noVal === 1)) {
          matchedOdd = Number(o.odd); matchedNo = noVal;
        } else if ((targetPick === 'MS X' || targetPick === 'MS 0' || targetPick === 'X' || targetPick === '0') && (oName === '0' || oName === 'X' || noVal === 2)) {
          matchedOdd = Number(o.odd); matchedNo = noVal;
        } else if ((targetPick === 'MS 2' || targetPick === '2') && (oName === '2' || noVal === 3)) {
          matchedOdd = Number(o.odd); matchedNo = noVal;
        }
      });

      if (matchedOdd) {
        console.log('🎯 Bülten kartından AI oranı güncellendi:', p.match, p.pick, 'Eski:' + p.odd, '→ Canlı Bülten Kartı:' + matchedOdd);
        if (p.initialOdd == null) p.initialOdd = p.odd;
        p.odd = matchedOdd;
        p.mktI = matchedMktI;
        p.no = matchedNo;
      }
    }
    return p;
  });

  // 2. EV'de henüz bulunamayan maçlar için canlı iddaa API servisini sorgula
  var unSynced = updated.filter(function(p) { return p.event_id; });
  if (!unSynced.length) return Promise.resolve(updated);
  
  var chain = Promise.resolve();
  var details = {};
  
  unSynced.forEach(function(p) {
    var id = Number(p.event_id);
    chain = chain.then(function() {
      return fetchEventDetailClient(id, true).then(function(d) {
        if (d) details[id] = d;
      }).catch(function() {});
    });
  });
  
  return chain.then(function() {
    return updated.map(function(p) {
      var d = details[p.event_id];
      if (!d || !d.m || !d.m.length) return p;
      
      var liveOdd = null;
      var targetPick = String(p.pick || '').trim().toLocaleUpperCase('tr');
      var msMarket = d.m.find(function(m) { return (m.st === 1 || m.st === 4) && (!m.sov || m.sov === '') && (m.o || []).length === 3; });
      if (!msMarket) {
        msMarket = d.m.find(function(m) {
          var o = m.o || [];
          if (o.length !== 3 || m.sov) return false;
          var n0 = String(o[0].n || '').trim(), n1 = String(o[1].n || '').trim(), n2 = String(o[2].n || '').trim();
          return (n0 === '1' && (n1 === '0' || n1 === 'X') && n2 === '2');
        });
      }
      if (msMarket && msMarket.o && msMarket.o.length === 3) {
        msMarket.o.forEach(function(o, idx) {
          var oName = String(o.n || (idx === 0 ? '1' : (idx === 1 ? '0' : '2'))).trim().toLocaleUpperCase('tr');
          var noVal = o.no || (idx + 1);
          if ((targetPick === 'MS 1' || targetPick === '1') && (oName === '1' || noVal === 1)) {
            liveOdd = Number(o.odd);
          } else if ((targetPick === 'MS X' || targetPick === 'MS 0' || targetPick === 'X' || targetPick === '0') && (oName === '0' || oName === 'X' || noVal === 2)) {
            liveOdd = Number(o.odd);
          } else if ((targetPick === 'MS 2' || targetPick === '2') && (oName === '2' || noVal === 3)) {
            liveOdd = Number(o.odd);
          }
        });
      }
      if (liveOdd) {
        if (p.initialOdd == null) p.initialOdd = p.odd;
        p.odd = liveOdd;
      }
      return p;
    });
  });
}

var _aiSlideIdx = 0;
var _aiSlideList = [];

function aiCardHtml(p, idx, total) {
  var stars = '⭐'.repeat(p.confidence_stars || 4);
  var confText = '%' + (p.confidence || 85) + ' Güven ' + stars;
  var curOdd = Number(p.odd) || 1.8;
  var initOdd = Number(p.initialOdd != null ? p.initialOdd : p.odd) || curOdd;
  var diff = Math.round((curOdd - initOdd) * 100) / 100;
  var diffHtml = (Math.abs(diff) >= 0.01)
    ? '<span style="font-size:11px!important;color:#ffb92e!important;font-weight:700!important;margin-right:6px!important;" title="İlk oran: @' + fmtOdd(initOdd) + '">İlk: @' + fmtOdd(initOdd) + (curOdd > initOdd ? ' ↗' : ' ↘') + '</span>'
    : '';

  return '<div class="ai-card-item" style="display:block!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;background:#142347!important;border:1px solid rgba(255,122,26,0.6)!important;border-radius:14px!important;padding:12px!important;font-family:var(--font)!important;">' +
    '<div class="ai-card-top" style="display:flex!important;justify-content:space-between!important;align-items:center!important;margin-bottom:6px!important;">' +
      '<span class="ai-card-lg" style="background:#ffb92e!important;color:#070d1a!important;-webkit-text-fill-color:#070d1a!important;font-family:var(--font)!important;font-weight:800!important;font-size:10px!important;padding:3px 8px!important;border-radius:6px!important;text-transform:uppercase!important;letter-spacing:.03em!important;max-width:130px!important;overflow:hidden!important;text-overflow:ellipsis!important;white-space:nowrap!important;">' + esc(p.league || 'Futbol') + '</span>' +
      '<span class="ai-card-conf" style="color:#3dd68c!important;-webkit-text-fill-color:#3dd68c!important;font-family:var(--font)!important;font-weight:700!important;font-size:11px!important;">' + confText + '</span>' +
    '</div>' +
    '<div class="ai-card-match" style="display:block!important;color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;font-family:var(--display)!important;font-size:15px!important;font-weight:800!important;margin:5px 0 8px 0!important;line-height:1.25!important;letter-spacing:-.02em!important;">' + esc(p.match) + '</div>' +
    '<div class="ai-card-pick-box" style="background:#1e315e!important;border:1px solid rgba(255,122,26,0.4)!important;border-radius:9px!important;padding:8px 10px!important;display:flex!important;justify-content:space-between!important;align-items:center!important;margin-bottom:6px!important;">' +
      '<span class="ai-card-pick-label" style="color:#ff7a1a!important;-webkit-text-fill-color:#ff7a1a!important;font-family:var(--font)!important;font-weight:700!important;font-size:13px!important;">' + esc(p.market ? (p.market + ': ' + p.pick) : p.pick) + '</span>' +
      '<div style="display:flex!important;align-items:center!important;">' +
        diffHtml +
        '<span class="ai-card-odd-tag" style="background:#ff7a1a!important;color:#070d1a!important;-webkit-text-fill-color:#070d1a!important;font-family:var(--display)!important;font-weight:800!important;font-size:14px!important;padding:3px 8px!important;border-radius:6px!important;letter-spacing:-.02em!important;">' + fmtOdd(curOdd) + '</span>' +
      '</div>' +
    '</div>' +
    '<div class="ai-card-reason-text" style="display:block!important;background:#0d162a!important;color:#f1f5f9!important;-webkit-text-fill-color:#f1f5f9!important;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif!important;font-size:12.5px!important;font-weight:500!important;line-height:1.48!important;padding:8px 12px!important;border-radius:8px!important;border:1px solid rgba(255,255,255,0.08)!important;border-left:3.5px solid #ff7a1a!important;font-style:normal!important;margin-bottom:8px!important;letter-spacing:0.01em!important;">💡 <b>AI Analizi:</b> ' + esc(p.reasoning || 'Gelişmiş Clasura AI analizi.') + '</div>' +
    '<div class="ai-card-btn-row" style="display:flex!important;gap:6px!important;margin-top:6px!important;">' +
      '<button type="button" class="btn-ai-submit" data-ai-post="' + p.id + '" style="flex:1!important;-webkit-flex:1!important;background:#ff7a1a!important;color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;border:none!important;border-radius:8px!important;font-family:var(--font)!important;font-weight:800!important;font-size:12.5px!important;height:36px!important;min-height:36px!important;cursor:pointer!important;text-align:center!important;-webkit-appearance:none!important;display:flex!important;align-items:center!important;justify-content:center!important;">📌 Öner (' + (idx + 1) + '/' + total + ')</button>' +
      '<button type="button" class="btn-ai-share-alt" data-ai-share="' + p.id + '" style="background:#25396e!important;color:#ffffff!important;-webkit-text-fill-color:#ffffff!important;border:1px solid #4a63a0!important;border-radius:8px!important;font-family:var(--font)!important;font-weight:700!important;font-size:11.5px!important;height:36px!important;min-height:36px!important;padding:0 10px!important;cursor:pointer!important;text-align:center!important;-webkit-appearance:none!important;display:flex!important;align-items:center!important;justify-content:center!important;">📲 Paylaş</button>' +
    '</div>' +
  '</div>';
}

function syncAiPagerChrome() {
  var total = _aiSlideList.length;
  var countEl = document.getElementById('aiSlideCount');
  if (countEl) countEl.textContent = total ? ((_aiSlideIdx + 1) + ' / ' + total) : '–';
  var prev = document.getElementById('aiPrevBtn');
  var next = document.getElementById('aiNextBtn');
  if (prev) prev.disabled = !total || _aiSlideIdx <= 0;
  if (next) next.disabled = !total || _aiSlideIdx >= total - 1;
}

function bindAiCardActions(container) {
  container.querySelectorAll('[data-ai-post]').forEach(function(b) {
    b.onclick = function(ev) {
      if (ev) ev.stopPropagation();
      var id = b.dataset.aiPost;
      var item = AI_PREDICTIONS.find(function(x) { return String(x.id) === id; });
      if (item) postAiPredictionToProposals(item);
    };
  });
  container.querySelectorAll('[data-ai-share]').forEach(function(b) {
    b.onclick = function(ev) {
      if (ev) ev.stopPropagation();
      var id = b.dataset.aiShare;
      var item = AI_PREDICTIONS.find(function(x) { return String(x.id) === id; });
      if (item) shareAiPrediction(item);
    };
  });
}

function bindAiPagerSwipe(viewport) {
  if (!viewport || viewport._aiSwipeBound) return;
  viewport._aiSwipeBound = true;
  var startX = 0, startY = 0, dx = 0, dy = 0, tracking = false;
  viewport.addEventListener('touchstart', function(e) {
    if (!e.touches || !e.touches.length) return;
    tracking = true;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    dx = 0; dy = 0;
  }, { passive: true });
  viewport.addEventListener('touchmove', function(e) {
    if (!tracking || !e.touches || !e.touches.length) return;
    dx = e.touches[0].clientX - startX;
    dy = e.touches[0].clientY - startY;
  }, { passive: true });
  viewport.addEventListener('touchend', function() {
    if (!tracking) return;
    tracking = false;
    if (Math.abs(dx) < 42 || Math.abs(dx) < Math.abs(dy)) return;
    if (dx < 0) goAiSlide(1);
    else goAiSlide(-1);
  }, { passive: true });
}

window.loadAiPredictions = loadAiPredictions;
function paintAiSlide() {
  var container = document.getElementById('aiPredictionsListBuild');
  if (!container) return;
  var total = _aiSlideList.length;
  if (!total) {
    container.innerHTML = '<div style="font-size:12px;color:#8fa0c8;padding:12px">Şu an gösterilecek AI tahmini bulunmuyor.</div>';
    syncAiPagerChrome();
    return;
  }
  if (_aiSlideIdx < 0) _aiSlideIdx = 0;
  if (_aiSlideIdx >= total) _aiSlideIdx = total - 1;
  var p = _aiSlideList[_aiSlideIdx];
  var dots = '';
  for (var i = 0; i < total; i++) {
    dots += '<span class="' + (i === _aiSlideIdx ? 'on' : '') + '" data-ai-dot="' + i + '"></span>';
  }
  container.innerHTML =
    '<div class="ai-pager-viewport" id="aiPagerViewport">' +
      aiCardHtml(p, _aiSlideIdx, total) +
    '</div>' +
    '<div class="ai-pager-dots">' + dots + '</div>';
  syncAiPagerChrome();
  bindAiCardActions(container);
  bindAiPagerSwipe(document.getElementById('aiPagerViewport'));
  container.querySelectorAll('[data-ai-dot]').forEach(function(d) {
    d.onclick = function() {
      _aiSlideIdx = Number(d.getAttribute('data-ai-dot')) || 0;
      paintAiSlide();
    };
  });
}

function goAiSlide(delta) {
  var total = _aiSlideList.length;
  if (!total) return;
  var next = _aiSlideIdx + delta;
  if (next < 0 || next >= total) return;
  _aiSlideIdx = next;
  paintAiSlide();
}

function renderAiPredictions() {
  var widget = document.getElementById('aiPredictionsWidgetBuild');
  var container = document.getElementById('aiPredictionsListBuild');
  if (!container) return;

  if (!AI_FEATURE_ENABLED || !AI_PREDICTIONS || !AI_PREDICTIONS.length) {
    _aiSlideList = [];
    _aiSlideIdx = 0;
    if (widget) widget.style.setProperty('display', 'none', 'important');
    syncAiPagerChrome();
    return;
  }

  if (widget) widget.style.setProperty('display', 'block', 'important');
  _aiSlideList = AI_PREDICTIONS.slice(0, 4);
  _aiSlideIdx = 0;
  paintAiSlide();
}

(function bindAiPagerButtons() {
  var prev = document.getElementById('aiPrevBtn');
  var next = document.getElementById('aiNextBtn');
  if (prev) prev.onclick = function() { goAiSlide(-1); };
  if (next) next.onclick = function() { goAiSlide(1); };
})();

function postAiPredictionToProposals(p) {
  if (!ME || !ME.name) {
    alert('Önerilere paylaşım yapmak için lütfen giriş yapın.');
    return;
  }
  
  var payload = {
    id: uid(),
    date: todayStr(),
    by_name: ME.name,
    match: p.match,
    league: p.league || '',
    market: p.market || 'Maç Sonucu',
    pick: p.pick,
    odd: Number(p.odd) || 1.80,
    event_id: p.event_id || null,
    ko: p.ko || null,
    comment: '🤖 Clasura AI Analizi (%' + (p.confidence || 85) + ' Güven): ' + (p.reasoning || '')
  };
  
  sbFetch('proposals?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(payload)
  }).then(function() {
    alert('📌 AI önerisi ' + ME.name + ' adıyla Öneriler akışına paylaşıldı!');
    refreshData().then(renderProps);
  }).catch(function(e) {
    alert('Paylaşım başarısız: ' + (e.message || e));
  });
}

function postAllAiPredictionsToProposals() {
  if (!ME || !ME.name) {
    alert('Önerilere paylaşım yapmak için lütfen giriş yapın.');
    return;
  }
  if (!AI_PREDICTIONS || !AI_PREDICTIONS.length) return;
  
  var items = AI_PREDICTIONS.slice(0, 4);
  var promises = items.map(function(p) {
    var payload = {
      id: uid(),
      date: todayStr(),
      by_name: ME.name,
      match: p.match,
      league: p.league || '',
      market: p.market || 'Maç Sonucu',
      pick: p.pick,
      odd: Number(p.odd) || 1.80,
      event_id: p.event_id || null,
      ko: p.ko || null,
      comment: '🤖 Clasura AI Analizi (%' + (p.confidence || 85) + ' Güven): ' + (p.reasoning || '')
    };
    return sbFetch('proposals?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(payload)
    });
  });
  
  Promise.all(promises).then(function() {
    alert('✨ 4 AI önerisi de ' + ME.name + ' adıyla Öneriler akışına paylaşıldı!');
    refreshData().then(renderProps);
  }).catch(function(e) {
    alert('Paylaşım sırasında hata oluştu: ' + (e.message || e));
  });
}

function addAiPredictionToDraft(p) {
  var d = draft();
  var existing = d.find(function(x) { return x.match === p.match && x.pick === p.pick; });
  if (existing) {
    alert('Bu AI önerisi zaten kupon taslağınızda ekli.');
    return;
  }
  
  d.push({
    id: uid(),
    eventId: p.event_id || null,
    mktI: null,
    no: null,
    match: p.match,
    league: p.league || '',
    ko: p.ko || null,
    market: p.market || 'Maç Sonucu',
    pick: p.pick,
    odd: Number(p.odd) || 1.80,
    comment: '🤖 Clasura AI Analizi: ' + (p.reasoning || ''),
    by: ME ? ME.name : 'AI',
    result: 'open'
  });
  
  saveDraft();
  renderMatches();
  renderBuilder();
  
  APP.draftDockCollapsed = false;
  renderBuilder();
  
  alert('🤖 AI önerisi taslağınıza eklendi!');
}

function shareAiPrediction(p) {
  var shareText = '🤖 Clasura AI Günlük Bahis Analizi\n\n' +
    '⚽ Maç: ' + p.match + '\n' +
    '🏆 Lig: ' + (p.league || 'Futbol') + '\n' +
    '🎯 Tahmin: ' + (p.market ? (p.market + ' - ') : '') + p.pick + ' (Oran: ' + fmtOdd(p.odd) + ')\n' +
    '🔥 Güven: %' + (p.confidence || 85) + '\n' +
    '💡 AI Yorumu: ' + (p.reasoning || '') + '\n\n' +
    '📲 Clasura App: https://gururp91.github.io/clasura-web/';

  if (navigator.share) {
    navigator.share({
      title: 'Clasura AI Bahis Önerisi',
      text: shareText,
      url: 'https://gururp91.github.io/clasura-web/'
    }).catch(function() {});
  } else if (navigator.clipboard) {
    navigator.clipboard.writeText(shareText).then(function() {
      alert('📋 AI Bahis Önerisi kopyalandı! WhatsApp veya sosyal medyada paylaşabilirsin.');
    }).catch(function() {
      alert(shareText);
    });
  } else {
    alert(shareText);
  }
}

/* =================== [MODULE: boot.js] =================== */
"use strict";
function applyPendingVoteToProposal(pr, pending){
  // Sunucu verisine sadece kullanıcının pending aksiyonunu uygula
  // Diğer üyelerin oylarına dokunma
  if(!pr||!pending)return;
  var ups=pr.votes||[],dns=pr.downs||[];
  var name=pending.name,kind=pending.kind;
  var target=kind==='up'?ups:dns;
  var other=kind==='up'?dns:ups;
  var ix=target.indexOf(name);
  if(pending.removing){
    if(ix>=0)target.splice(ix,1);
  }else{
    if(ix<0)target.push(name);
    var ox=other.indexOf(name);
    if(ox>=0)other.splice(ox,1);
  }
  pr.votes=ups;pr.downs=dns;
}
function loadCachedState(){
  try{
    var raw=localStorage.getItem('clasura_cached_state_v2');
    if(raw){
      var cached=JSON.parse(raw);
      if(cached&&typeof cached==='object'&&Array.isArray(cached.proposals)&&cached.proposals.length>0){
        S=cached;
        if(cached.agentComments&&typeof APP!=='undefined'&&APP){APP.agentComments=cached.agentComments;}
        return true;
      }
    }
  }catch(e){}
  return false;
}

function refreshData(){
  var pendingAtStart={};
  Object.keys(_votePending).forEach(function(id){
    if(_votePending[id]&&typeof _votePending[id]==='object')pendingAtStart[id]=_votePending[id];
  });
  return rpc('bootstrap').then(function(b){
    if(b&&b.proposals&&b.proposals.length>0){
      S=b;
    }else if(!S||!S.proposals||S.proposals.length===0){
      S=b;
    }else{
      if(b&&b.settings&&b.settings.members&&b.settings.members.length)S.settings=b.settings;
      if(b&&b.votesRevealed)S.votesRevealed=b.votesRevealed;
    }
    Object.keys(pendingAtStart).forEach(function(id){
      var pr=getProposal(id);
      applyPendingVoteToProposal(pr,pendingAtStart[id]);
    });
    renderAll();
  }).catch(function(e){
    renderAll();
    if(!S||!S.proposals||!S.proposals.length){
      toast('Sunucuya bağlanılamadı, tekrar deneniyor...');
    }
  });
}
function renderAll(){renderHeader();renderProps();renderBuilder();renderBasket();renderCoupons();renderSettings();
  if(document.getElementById('tab-stats').style.display!=='none')renderStats();}

document.getElementById('bDate').value=todayStr();

var _booted=false;
function bootApp(){
  if(_booted)return;
  _booted=true;
  if (typeof isGatePassed === 'function' && !isGatePassed()) {
    showGateOverlay(function() {
      initAppCore();
    });
    return;
  }
  initAppCore();
}

function initAppCore(){
  restoreSession();
  checkAppUpdate();
  if(ME.name)setLoginOpen(false);
  try { if (typeof loadAgentReport === 'function') loadAgentReport(); } catch(e){}

  // 1. ANINDA ÖNBELLEKLE BAŞLAT (0 ms — Mavi ekranda donma/bekleme olmaz)
  var hasCache = loadCachedState();
  if(hasCache){
    try{ renderAll(); }catch(err){ console.warn('Cache renderAll warning:', err); }
  }else{
    var pList = document.getElementById('propList');
    if(pList && !pList.innerHTML.trim()){
      pList.innerHTML = '<div style="text-align:center;padding:48px 16px;color:#94a3b8;">' +
        '<div style="width:36px;height:36px;border:3px solid rgba(255,122,26,0.25);border-top-color:#ff7a1a;border-radius:50%;margin:0 auto 14px;animation:sp 0.8s linear infinite;"></div>' +
        '<div style="font-size:14px;font-weight:600;color:#e2e8f0;">Bülten yükleniyor...</div>' +
        '</div>';
    }
  }

  // 2. Arka planda sunucudan taze veriyi çek
  refreshData().then(function(){
    tryAutoLogin();
    fetchEvents();
    loadAiPredictions();
    startRealtime();
  }).catch(function(){
    tryAutoLogin();
  });
}

function safeBootApp(){
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',function(){bootApp();});
  }else{
    bootApp();
  }
}

// 600ms CDN / CustomElements timeout race: Ionic CDN gecikse bile uygulama kilitlenmez
if(window.customElements&&customElements.whenDefined){
  Promise.race([
    Promise.all([customElements.whenDefined('ion-app'),customElements.whenDefined('ion-modal')]),
    new Promise(function(resolve){setTimeout(resolve,600);})
  ]).then(safeBootApp).catch(safeBootApp);
}else{
  safeBootApp();
}
setTimeout(safeBootApp,800);
// Sayfa açıkken oranlar saatte bir kendiliğinden tazelenir
setInterval(function(){ if(document.visibilityState==='visible')fetchEvents(); }, 60*60*1000);

function applyVotesToProposal(proposalId,rows){
  var pr=getProposal(proposalId);
  if(!pr)return;
  var ups=[],downs=[];
  (rows||[]).forEach(function(v){
    if(v.kind==='up')ups.push(v.member_name);
    else downs.push(v.member_name);
  });
  if(_votePending[proposalId])return; // kendi optimistic oyu bitene kadar ezme
  pr.votes=ups;pr.downs=downs;
  patchPropCard(pr);
}
function fetchVotesForProposal(proposalId){
  return sbFetch('proposal_votes?proposal_id=eq.'+encodeURIComponent(proposalId)+'&select=*')
    .then(function(rows){applyVotesToProposal(proposalId,rows||[]);});
}
var _softRefreshBusy=false;
function softRefreshFromServer(){
  if(_softRefreshBusy)return Promise.resolve();
  _softRefreshBusy=true;
  // Pending aksiyonları önceden al (sbBootstrap bitmeden silinebilir)
  var pendingAtStart={};
  Object.keys(_votePending).forEach(function(id){
    if(_votePending[id]&&typeof _votePending[id]==='object')pendingAtStart[id]=_votePending[id];
  });
  return sbBootstrap().then(function(b){
    S=b;
    // Sunucu verisine SADECE kullanıcının aksiyonunu uygula
    // (tüm stale votes array'i değil — diğer oylar korunur)
    Object.keys(pendingAtStart).forEach(function(id){
      var pr=getProposal(id);
      applyPendingVoteToProposal(pr,pendingAtStart[id]);
    });
    renderHeader();renderProps();renderCoupons();
    if(document.getElementById('tab-stats').style.display!=='none')renderStats();
    // RPC bitmiş ama fetch esnasındaki pending'i koruduk — sunucudan doğrula
    Object.keys(pendingAtStart).forEach(function(id){
      if(!_votePending[id])fetchVotesForProposal(id).catch(function(){});
    });
  }).catch(function(){}).finally(function(){
    _softRefreshBusy=false;
  });
}
var _updateCheckBusy=false;
function checkAppUpdate(){
  if(_updateCheckBusy)return Promise.resolve();
  _updateCheckBusy=true;
  return fetch('version.json?t='+Date.now(),{cache:'no-store'}).then(function(r){
    if(!r.ok)throw new Error('version');
    return r.json();
  }).then(function(d){
    var v=d&&d.v;if(!v)return;
    var cur='';
    try{cur=localStorage.getItem('kk-app-ver')||'';}catch(e){}
    if(!cur){
      try{localStorage.setItem('kk-app-ver',v);}catch(e){}
      return;
    }
    if(cur!==v){
      try{
        localStorage.setItem('kk-app-ver',v);
        localStorage.removeItem('kk-ev');
        localStorage.removeItem('kk-comps');
      }catch(e){}
      var base=location.pathname||'/';
      location.replace(base+'?v='+encodeURIComponent(v)+'&t='+Date.now());
    }
  }).catch(function(){}).finally(function(){_updateCheckBusy=false;});
}
window.kkCheckUpdate=checkAppUpdate;
var _rtPollTimer=null,_rtLive=false;
function startVotePoll(){
  if(_rtPollTimer||_rtLive)return;
  _rtPollTimer=setInterval(function(){
    if(document.visibilityState==='visible'&&!_rtLive)softRefreshFromServer();
  },20000);
}
function stopVotePoll(){
  if(_rtPollTimer){clearInterval(_rtPollTimer);_rtPollTimer=null;}
}
function onVoteChange(payload){
  var row=(payload&&payload.new)||(payload&&payload.old)||null;
  var pid=row&&row.proposal_id;
  if(pid)fetchVotesForProposal(pid).catch(function(){softRefreshFromServer();});
  else softRefreshFromServer();
}
function startRealtime(){
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState==='visible'){
      checkAppUpdate();
      softRefreshFromServer();
    }
  });
  setInterval(function(){
    if(document.visibilityState==='visible')checkAppUpdate();
  },30*1000);
  if(!window.supabase||!SB_URL||!SB_KEY){
    startVotePoll();
    return;
  }
  try{
    var client=window.supabase.createClient(SB_URL,SB_KEY);
    client.channel('kk-live')
      .on('postgres_changes',{event:'*',schema:'public',table:'proposal_votes'},onVoteChange)
      .on('postgres_changes',{event:'*',schema:'public',table:'proposals'},softRefreshFromServer)
      .on('postgres_changes',{event:'*',schema:'public',table:'coupons'},softRefreshFromServer)
      .on('postgres_changes',{event:'*',schema:'public',table:'adjustments'},softRefreshFromServer)
      .on('postgres_changes',{event:'*',schema:'public',table:'analytics_events'},softRefreshFromServer)
      .subscribe(function(status){
        if(status==='SUBSCRIBED'){_rtLive=true;stopVotePoll();}
        else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
          _rtLive=false;startVotePoll();
        }
      });
    // Realtime 5 saniyede bağlanamazsa yedek polling başlat
    setTimeout(function(){
      if(!_rtLive)startVotePoll();
    },5000);
  }catch(e){
    startVotePoll();
  }
}

