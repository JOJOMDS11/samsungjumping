/* JOJO TV — Tizen web app */
(function () {
  'use strict';

  var PPV_API = 'https://jojovendas.vercel.app';
  var LIBRARY = 'https://jojomds11.github.io/wrestling-chronology-feed';
  var CONNECT = 'https://wrestling-collection.pwlover.workers.dev/tv/connect';
  var VERSION = '1.0.5';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var state = { destination: 'home', token: localStorage.getItem('jojo_tizen_device_token') || '', library: [], companyEvents: {}, selectedCompany: 'TODAS', selectedYear: 0, companyLoading: false, companies: {}, products: [], owned: [], pairing: null, pollTimer: null, modal: null, player: null, currentVideo: null, search: '' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function bool(v) { return v === true || v === 1 || String(v).toLowerCase() === 'true'; }
  function first(o, keys) { for (var i=0;i<keys.length;i++) if (o && o[keys[i]] != null && String(o[keys[i]]).trim() !== '') return o[keys[i]]; return ''; }
  function toast(message) { var el=$('#toast'); el.textContent=message; el.className='toastShow'; clearTimeout(el._timer); el._timer=setTimeout(function(){el.className='';},3200); }
  function http(url, options) {
    options = options || {};
    options.cache = 'no-store';
    options.headers = options.headers || {};
    options.headers.Accept = 'application/json';
    if (options.bearer) options.headers.Authorization = 'Bearer ' + options.bearer;
    if (options.body) {
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(options.body);
    }

    var timeout = setTimeout(function () {
      if (options.controller) options.controller.abort();
    }, 15000);

    if (typeof AbortController !== 'undefined') {
      options.controller = new AbortController();
      options.signal = options.controller.signal;
    }

    return fetch(url, options).then(function (response) {
      return response.text().then(function (text) {
        clearTimeout(timeout);
        var data = {};
        try { data = JSON.parse(text || '{}'); }
        catch (error) { data = {message:'Resposta inválida do servidor'}; }
        if (!response.ok || data.success === false) throw new Error(data.message || 'Erro HTTP ' + response.status);
        return data;
      });
    }).catch(function (error) {
      clearTimeout(timeout);
      throw error;
    });
  }

  function sources(row) { var a=row.sources||[]; return Array.isArray(a)?a:[]; }
  function findArchive(row) { var a=sources(row); for(var i=0;i<a.length;i++){var s=a[i]||{};var u=String(s.url||s.publicPlaybackUrl||'');var t=String(s.type||'').toLowerCase(); if(/^https?:\/\//.test(u)&&(t==='archive'||/\.mp4($|\?|#)/i.test(u)||/\.m3u8($|\?|#)/i.test(u)||/\.webm($|\?|#)/i.test(u))) return {url:u,type:/\.m3u8/i.test(u)?'hls':'mp4'};} return null; }
  function eventFrom(row, company) {
    var source=findArchive(row); var title=row.title||row.show||row.name||''; if(!title)return null;
    return {id:String(row.id||title),company:String(company||row.company||'').toUpperCase(),title:title,date:String(row.date||''),year:Number(row.year||0),show:String(row.show||row.brand||''),thumbnail:String(row.thumbnail||row.poster||''),description:String(row.description||''),source:source,bilibili:''};
  }
  function formatDate(d) { if(!d)return ''; var x=new Date(d.length===10?d+'T12:00:00':d); return isNaN(x)?d:x.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric'}); }
  function parseTime(v) { if(!v)return null; var d=new Date(v); return isNaN(d)?null:d; }
  function liveAt(p) { if(bool(p.liveNow)||bool(p.is_live))return true; var s=parseTime(p.eventStartsAt||p.event_starts_at||p.eventDate); var e=parseTime(p.eventEndsAt||p.event_ends_at||''); return s&&e?Date.now()>=s.getTime()&&Date.now()<=e.getTime():false; }
  function normalizeProduct(p) { var card=p.fight_card||p.fightCard||[]; return {id:String(p.id||''),eventId:String(p.event_id||p.eventId||''),title:String(p.event_title||p.title||p.product_name||''),company:String(p.company||''),posterUrl:String(p.poster_url||p.posterUrl||''),eventDate:String(p.event_date||p.eventDate||''),eventTime:String(p.event_time||''),priceCents:Number(p.price_cents||p.priceCents||0),watchEnabled:bool(p.watch_enabled||p.watchEnabled),eventStartsAt:String(p.event_starts_at||p.eventStartsAt||''),eventEndsAt:String(p.event_ends_at||p.eventEndsAt||''),liveNow:bool(p.is_live||p.live_now||p.liveNow),fightCard:Array.isArray(card)?card:[]}; }

  function setDestination(name) {
    state.destination=name; closeModal(false); $$('.navitem').forEach(function(b){b.classList.toggle('active',b.dataset.destination===name);});
    render(); window.scrollTo(0,0);
  }

  function render() {
    var c=$('#content');
    if(state.destination==='home') renderHome(c);
    else if(state.destination==='library') renderLibrary(c);
    else if(state.destination==='store') renderStore(c);
    else if(state.destination==='watch') renderWatch(c);
    else if(state.destination==='account') renderAccount(c);
  }

  function heroProduct() { var live=state.owned.find(function(p){return liveAt(p)&&p.watchEnabled;}); return live||state.owned[0]||state.products[0]; }
  function coverUrl(p) { if(p.thumbnail)return p.thumbnail; if(p.posterUrl)return p.posterUrl; var e=state.library.find(function(x){return x.company.toLowerCase()==String(p.company||'').toLowerCase();}); return e&&e.thumbnail?e.thumbnail:''; }
  function coverStyle(url) { return url?'background-image:url("'+esc(url).replace(/"/g,'&quot;')+'")':''; }

  function renderHome(c) {
    var hero=heroProduct(); var bg=hero?coverUrl(hero):'';
    c.innerHTML=(hero?'<div class="hero" style="'+coverStyle(bg)+'"><div class="heroShade"></div><div class="heroInfo"><div class="eyebrow>'+
      (liveAt(hero)?'AO VIVO':'DESTAQUE JOJO')+'</div><h1>'+esc(hero.title)+'</h1><p>'+esc(hero.company||'JOJO TV')+' · '+esc(formatDate(hero.eventDate||hero.date))+'</p><div class="actions"><button class="btn primary focusable" data-action="heroWatch">'+
      (liveAt(hero)?'ASSISTIR AGORA':'VER DETALHES')+'</button><button class="btn secondary focusable" data-action="heroStore">LOJA PPV</button></div></div></div>':'')+
      section('COMPANHIAS',{kind:'companies'})+section('Destaques do acervo',{kind:'library'})+section('LOJA PPV',{kind:'store'});
  }
  function section(title,args) {
    var cards='';
    if(args.kind==='companies'){
      var names=['WWE','WCW','ECW','TNA','ROH','NJPW','NXT','AEW','LUCHA','STARDOM'];
      cards=names.map(function(n){var e=state.library.find(function(x){return x.company===n;});return '<button class="card tall focusable" data-action="company" data-company="'+n+'"><div class="cover">'+artworkImage(e&&e.thumbnail,n)+'</div><div class="cardInfo"><strong>'+n+'</strong><small>VER CATÁLOGO</small></div></button>';}).join('');
    }
    if(args.kind==='library'){
      cards=state.library.filter(function(e){return e.source;}).slice(0,12).map(function(e){return '<button class="card focusable" data-action="event" data-id="'+esc(e.id)+'"><div class="cover">'+artworkImage(e.thumbnail,e.title)+'</div><div class="cardInfo"><strong>'+esc(e.title)+'</strong><small>'+esc(e.company)+' · '+esc(e.date)+'</small></div></button>';}).join('');
    }
    if(args.kind==='store'){
      cards=state.products.slice(0,12).map(function(p){return '<button class="card tall focusable" data-action="product" data-id="'+esc(p.id)+'"><div class="cover">'+artworkImage(p.posterUrl,p.title)+'</div><div class="cardInfo"><strong>'+esc(p.title)+'</strong><small>'+esc(p.company)+' · R$ '+(p.priceCents/100).toFixed(2)+'</small></div></button>';}).join('');
    }
    return '<div class="sectionHead"><h2>'+title+'</h2><small>Use as setas e Enter</small></div><div class="rail">'+cards+'</div>';
  }

  function renderLibrary(c) {
    var companies = ['TODAS','WWE','WCW','ECW','TNA','ROH','NJPW','NXT','AEW','LUCHA','STARDOM'];
    var q = state.search.toLowerCase();
    var selected = state.selectedCompany;
    var key = selected.toLowerCase();
    var list = selected === 'TODAS'
      ? state.library.filter(function (e) { return e.source; })
      : (state.companyEvents[key] || []);

    list = list.filter(function (e) {
      if (!e.source) return false;
      if (q && e.title.toLowerCase().indexOf(q) < 0 && e.company.toLowerCase().indexOf(q) < 0) return false;
      if (state.selectedYear && Number(e.year || String(e.date).slice(0,4)) !== state.selectedYear) return false;
      return true;
    });

    var years = [];
    (selected === 'TODAS' ? state.library : (state.companyEvents[key] || [])).forEach(function (e) {
      var year = Number(e.year || String(e.date).slice(0,4));
      if (year && years.indexOf(year) < 0) years.push(year);
    });
    years.sort(function (a,b) { return b-a; });

    c.innerHTML = '<div class="sectionHead"><h2>ACERVO</h2><small>' + list.length + ' títulos com vídeo</small></div>'
      + '<div class="toolbar"><input id="search" class="search focusable" type="text" placeholder="Pesquisar título…" value="' + esc(state.search) + '"><button class="btn focusable" data-action="clearSearch">LIMPAR</button></div>'
      + '<div class="companyRow">' + companies.map(function (n) {
          return '<button class="chip focusable ' + (n === selected ? 'active' : '') + '" data-action="company" data-company="' + n + '">' + n + '</button>';
        }).join('') + '</div>'
      + (selected !== 'TODAS' ? '<div class="sectionHead"><h2>' + esc(selected) + '</h2><small>Selecionar ano</small></div><div class="yearRow">'
          + '<button class="chip focusable ' + (!state.selectedYear ? 'active' : '') + '" data-action="year" data-year="0">TODOS</button>'
          + years.map(function (year) { return '<button class="chip focusable ' + (state.selectedYear === year ? 'active' : '') + '" data-action="year" data-year="' + year + '">' + year + '</button>'; }).join('')
          + '</div>' : '')
      + (state.companyLoading ? '<div class="empty">Carregando o catálogo ' + esc(selected) + '…</div>' : '')
      + '<div class="grid">' + list.map(function (e) {
          return '<button class="card tall focusable" data-action="event" data-id="' + esc(e.id) + '"><div class="cover">' + artworkImage(e.thumbnail,e.title) + '</div><div class="cardInfo"><strong>' + esc(e.title) + '</strong><small>' + esc(e.company) + ' · ' + esc(e.date) + '</small></div></button>';
        }).join('') + '</div>'
      + (!state.companyLoading && selected !== 'TODAS' && !list.length ? '<div class="empty">Nenhum vídeo encontrado para esta seleção.</div>' : '');
  }

  function renderStore(c) {
    c.innerHTML='<div class="sectionHead"><h2>LOJA PPV</h2><small>Pagamento seguro pelo celular</small></div><div class="grid">'+state.products.map(function(p){return '<button class="card tall focusable" data-action="product" data-id="'+esc(p.id)+'"><div class="cover">'+artworkImage(p.posterUrl,p.title)+'</div><div class="cardInfo"><strong>'+esc(p.title)+'</strong><small>'+esc(p.company)+' · R$ '+(p.priceCents/100).toFixed(2)+'</small></div></button>';}).join('')+'</div>'+(!state.products.length?'<div class="empty">Nenhuma oferta disponível no momento.</div>':'');
  }

  function renderWatch(c) {
    var live=state.owned.filter(function(p){return p.watchEnabled&&liveAt(p);});
    var all=state.owned.slice();
    c.innerHTML=(live.length?'<div class="liveBanner"><div class="eyebrow">AO VIVO</div><h2>'+live.length+' transmissão disponível</h2></div>':'')+'<div class="sectionHead"><h2>JOJO WATCH</h2><small>'+all.length+' PPV confirmado(s)</small></div><div class="watchRows">'+all.map(function(p){var bg=p.posterUrl||coverUrl(p);return '<button class="watchRow focusable" data-action="owned" data-id="'+esc(p.eventId||p.id)+'"><div class="watchPoster">'+artworkImage(bg,p.title)+'</div><div class="watchRowInfo"><h3>'+esc(p.title)+'</h3><p>'+esc(p.company)+' · '+esc(formatDate(p.eventDate))+ (liveAt(p)?' · AO VIVO':'')+'</p></div><span class="btn primary">ASSISTIR AGORA</span></button>';}).join('')+'</div>'+(!all.length?'<div class="empty">Nenhum PPV confirmado nesta conta.<br><br><button class="btn primary focusable" data-action="goStore">VER LOJA</button></div>':'');
  }

  function renderAccount(c) {
    c.innerHTML='<div class="accountPanel"><h1>CONTA</h1><div><div class="accountStat"><small>PPVs confirmados</small><b>'+state.owned.length+'</b></div><div class="accountStat"><small>Estado</small><b>'+ (state.token?'VINCULADA':'PENDENTE')+'</b></div></div><div class="actions"><button class="btn focusable" data-action="refreshAccess">ATUALIZAR ACESSOS</button><button class="btn danger focusable" data-action="disconnect">DESVINCULAR TV</button></div></div><p style="margin-top:24px;color:var(--muted)">Versão Tizen '+VERSION+'</p><button class="btn focusable" data-action="checkUpdate">VERIFICAR ATUALIZAÇÃO</button>';
  }

  function openModal(html, cls) { state.modal=true; $('#modalRoot').innerHTML='<div class="modalBackdrop"><div class="modal '+(cls||'')+'">'+html+'<div class="actions"><button class="btn secondary focusable" data-action="closeModal">VOLTAR</button></div></div></div>'; focusFirst(); }
  function closeModal(force) { state.modal=false; $('#modalRoot').innerHTML=''; if(force!==false) focusActiveOrNav(); }
  function openEvent(id) {
    var all = state.library.slice();
    Object.keys(state.companyEvents).forEach(function (key) { all = all.concat(state.companyEvents[key] || []); });
    var found = null;
    all.some(function (x) { if (String(x.id) === String(id)) { found = x; return true; } return false; });
    var e = found;
    if (!e) return;
    openModal('<div class="eyebrow">'+esc(e.company||'ACERVO')+'</div><h1>'+esc(e.title)+'</h1><p>'+esc(e.description||e.show||'')+'</p><p>'+esc(formatDate(e.date))+'</p>'+(e.bilibili?'<a class="btn primary" href="'+esc(e.bilibili)+'" target="_blank">ABRIR NO BILIBILI</a>':'')+'<div class="actions">'+(e.source?'<button class="btn primary focusable" data-action="playEvent" data-id="'+esc(e.id)+'">ASSISTIR AGORA</button>':'')+'</div>','product');
  }
  function openProduct(id) { var p=state.products.find(function(x){return x.id===id;}); if(!p)return; var owned=state.owned.some(function(x){return x.eventId===p.eventId||x.id===p.id||x.id===p.eventId;}); openModal('<div class="eyebrow">'+esc(p.company||'PPV')+'</div><h1>'+esc(p.title)+'</h1><p>'+esc(formatDate(p.eventDate))+ (p.eventTime?' · '+esc(p.eventTime):'')+'</p><h2>R$ '+(p.priceCents/100).toFixed(2)+'</h2>'+fightCard(p)+ (owned?' <button class="btn primary focusable" data-action="owned" data-id="'+esc(p.eventId||p.id)+'">ASSISTIR AGORA</button>':' <button class="btn primary focusable" data-action="checkout" data-id="'+esc(p.id)+'">COMPRAR NO CELULAR</button>'),'product'); }
  function fightCard(p){if(!p.fightCard||!p.fightCard.length)return '<p>Os combates ainda não foram publicados.</p>';return '<div class="fightCard"><h3>CARD DE LUTAS</h3>'+p.fightCard.map(function(f){return '<div class="fightRow"><strong>'+esc(f.title||'Combate')+'</strong><span>'+esc(f.participants||'')+(f.stipulation?' · '+esc(f.stipulation):'')+'</span></div>';}).join('')+'</div>';}

  function openPairing() {
    if(state.token){setDestination('home');return;} state.destination='account';
    http(PPV_API+'/api/tv/pair/start',{method:'POST',body:{device_name:'Samsung Tizen TV',platform:'tizen_tv',app_version:VERSION}}).then(function(d){state.pairing={pairId:d.pair_id,secret:d.device_secret,userCode:d.user_code,connectUrl:d.connect_url||CONNECT+'?code='+encodeURIComponent(d.user_code),expires:d.expires_in||300}; renderPairing(); pollPairing();}).catch(function(e){openModal('<div class="eyebrow">ERRO DE CONEXÃO</div><h1>Não foi possível iniciar o pareamento</h1><p>'+esc(e.message)+'</p><button class="btn primary focusable" data-action="retryPair">TENTAR NOVAMENTE</button>');});
  }
  function renderPairing() { var p=state.pairing; openModal('<div class="eyebrow">CONECTAR TV</div><h1>Pareie pelo celular</h1><div class="qrBox"><div class="qrCanvasWrap"><img id="pairQr" alt="QR Code de pareamento" width="256" height="256" src="https://api.qrserver.com/v1/create-qr-code/?size=256x256&margin=12&data='+encodeURIComponent(p.connectUrl)+'"></div><div class="pairText"><p>Escaneie o QR Code ou abra:</p><div class="pairCode">'+esc(p.userCode)+'</div><p><strong>JOJO.TV</strong><br>'+esc(p.connectUrl)+'</p><p>Aguarde a aprovação no celular…</p><button class="btn primary focusable" data-action="retryPair">ATUALIZAR CONEXÃO</button></div></div>'); }
  function pollPairing() { clearInterval(state.pollTimer); state.pollTimer=setInterval(function(){var p=state.pairing;if(!p)return; http(PPV_API+'/api/tv/pair/poll',{method:'POST',body:{pair_id:p.pairId,device_secret:p.secret}}).then(function(d){if(d.status==='approved'&&d.device_token){clearInterval(state.pollTimer);state.token=d.device_token;localStorage.setItem('jojo_tizen_device_token',state.token);closeModal(false);toast('TV conectada com sucesso');setDestination('home');loadAll();}}).catch(function(){ });},3000); }

  function startCheckout(id) { if(!state.token){openPairing();return;} var p=state.products.find(function(x){return x.id===id}); if(!p)return; http(PPV_API+'/api/tv/purchase/start',{method:'POST',bearer:state.token,body:{product_id:p.id}}).then(function(d){openModal('<div class="eyebrow">CHECKOUT</div><h1>Conclua no celular</h1><div class="qrBox"><div class="qrCanvasWrap"><img id="checkoutQr" alt="QR Code de checkout" width="256" height="256" src="https://api.qrserver.com/v1/create-qr-code/?size=256x256&margin=12&data='+encodeURIComponent(d.checkout_url||'')+'"></div><div class="pairText"><p>Escaneie o QR Code ou use o endereço exibido no seu celular.</p><p style="word-break:break-all">'+esc(d.checkout_url||'')+'</p></div></div>','product');}).catch(function(e){toast(e.message);}); }

  function playLibrary(id) {
    var all = state.library.slice();
    Object.keys(state.companyEvents).forEach(function (key) { all = all.concat(state.companyEvents[key] || []); });
    var event = null;
    all.some(function (x) { if (String(x.id) === String(id)) { event = x; return true; } return false; });
    if (!event || !event.source) return;
    openPlayer({title:event.title,type:event.source.type,url:event.source.url});
  }
  function formatTime(seconds) {
    seconds = isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
    var h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60;
    return (h ? h + ':' : '') + (m < 10 ? '0'+m : m) + ':' + (s < 10 ? '0'+s : s);
  }

  function openPlayer(g) {
    state.player=g;
    $('#modalRoot').innerHTML='<div class="player"><video id="tvVideo" autoplay></video><div class="playerTop"><div><small>JOJO TV</small><strong>'+esc(g.title||'Reprodução')+'</strong></div><button class="playerClose focusable" data-action="closePlayer">SAIR</button></div><div class="playerControls"><button class="playerPlay focusable" data-action="playPause"><span id="playSymbol">Ⅱ</span></button><div class="progress"><div id="progressBar"></div></div><span id="timeLabel" class="timeLabel">00:00 / 00:00</span></div></div>';
    var v=$('#tvVideo');
    v.src=g.url;
    v.load();
    v.play().catch(function(){toast('Pressione OK para iniciar o vídeo');});
    v.ontimeupdate=function(){
      var bar=$('#progressBar'), label=$('#timeLabel'), symbol=$('#playSymbol');
      if(bar&&v.duration) bar.style.width=(v.currentTime/v.duration*100)+'%';
      if(label) label.textContent=formatTime(v.currentTime)+' / '+formatTime(v.duration);
      if(symbol) symbol.textContent=v.paused?'▶':'Ⅱ';
    };
    v.onended=function(){var symbol=$('#playSymbol');if(symbol)symbol.textContent='▶';};
    focusFirst();
  }
  function closePlayer() { var v=$('#tvVideo'); if(v){v.pause();v.removeAttribute('src');v.load();} if(state.player&&state.player.sessionToken&&state.token)http(PPV_API+'/api/tv/watch/close',{method:'POST',bearer:state.token,body:{session_token:state.player.sessionToken}}).catch(function(){}); state.player=null; $('#modalRoot').innerHTML=''; render(); focusFirst(); }
  function watchEvent(id) { if(!state.token){openPairing();return;} http(PPV_API+'/api/tv/watch/'+encodeURIComponent(id),{bearer:state.token}).then(function(d){var p=d.player||{};openPlayer({title:(d.event&&d.event.title)||'JOJO WATCH',type:p.type||'hls',url:p.url,sessionToken:d.session_token||'',eventId:id});}).catch(function(e){toast(e.message||'Não foi possível iniciar a reprodução');}); }

  function loadLibrary() { return http(LIBRARY+'/assets/fast-home.json').then(function(d){var out=[];var companies=d.companies||{};Object.keys(companies).forEach(function(company){(companies[company]||[]).forEach(function(row){var e=eventFrom(row,company);if(e&&e.source)out.push(e);});});state.library=out;return out;}).catch(function(){state.library=[];}); }
  function loadProducts() { return http(PPV_API+'/api/ppv/catalog').then(function(d){state.products=(d.products||d.catalog||[]).map(normalizeProduct);}).catch(function(){state.products=[];}); }
  function loadAccess() { if(!state.token)return Promise.resolve(); return http(PPV_API+'/api/tv/me/access',{bearer:state.token}).then(function(d){state.owned=(d.access||d.grants||[]).map(normalizeProduct);var liveCount=state.owned.filter(function(p){return p.watchEnabled&&liveAt(p);}).length;var badge=$('#liveBadge');badge.hidden=!liveCount;if(liveCount)badge.textContent=''+liveCount+' AO VIVO';localStorage.setItem('jojo_tizen_access_cache',JSON.stringify(state.owned));}).catch(function(e){if(e.message&&(e.message.indexOf('401')>=0||e.message.toLowerCase().indexOf('token')>=0)){state.token='';localStorage.removeItem('jojo_tizen_device_token');}}); }
  function loadAll(){
    loading(true);
    var settled = 0;
    function finishOne(){settled++; if(settled >= 3) loading(false);}
    loadLibrary().then(function(){finishOne();render();updateBadgeStatus(true);}).catch(function(){finishOne();updateBadgeStatus(false);});
    loadProducts().then(function(){finishOne();render();}).catch(function(){finishOne();});
    loadAccess().then(function(){finishOne();render();}).catch(function(){finishOne();});
    setTimeout(function(){loading(false);render();},5000);
  }
  function loading(on){var e=$('#loadingScreen');if(e)e.hidden=!on;}

  function revoke(){if(!state.token){toast('TV já está desconectada');return;}http(PPV_API+'/api/tv/device/revoke',{method:'POST',bearer:state.token,body:{}}).finally(function(){state.token='';state.owned=[];localStorage.removeItem('jojo_tizen_device_token');closeModal(false);setDestination('account');openPairing();});}

  function refreshAccess(){toast('Atualizando acessos…');loadAccess().then(function(){render();toast('Acessos atualizados');});}
  function updateBadgeStatus(on){var d=$('#statusDot');d.className='status-dot '+(on?'online':'offline');}
  function checkUpdate(){var u='version.json?cb='+Date.now();fetch(u,{cache:'no-store'}).then(function(r){return r.json();}).then(function(v){if(v.version&&v.version!==VERSION){$('#modalRoot').innerHTML='<div class="updateBanner"><h3>Atualização disponível</h3><p>Versão '+esc(v.version)+'</p><div class="actions"><button class="btn primary focusable" data-action="reloadApp">ATUALIZAR AGORA</button><button class="btn secondary focusable" data-action="closeModal">DEPOIS</button></div></div>';focusFirst();}else toast('Você já está na versão mais recente ('+VERSION+')');}).catch(function(){toast('Não foi possível verificar atualizações');});}

  function focusFirst(){var root=$('#modalRoot').innerHTML?$('#modalRoot'):$('#content');var firstEl=$('.focusable',root)||$('.navitem.active')||$('.navitem');if(firstEl)firstEl.focus();}
  function focusActiveOrNav(){var active=$('.navitem.active')||$('.navitem');if(active)active.focus();}

  function getFocusable(root){return $$('.focusable',root||document).filter(function(e){return e.offsetParent!==null&&!e.disabled;});}
  function moveFocus(direction) {var active=document.activeElement;if(!active||!active.classList.contains('focusable')){focusFirst();return;}var r=active.getBoundingRect?active.getBoundingRect():active.getBoundingClientRect();var candidates=getFocusable(document);var best=null,bestScore=1e12;candidates.forEach(function(e){if(e===active)return;var q=e.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,qx=q.left+q.width/2,qy=q.top+q.height/2,dx=qx-cx,dy=qy-cy,valid=false;if(direction==='left')valid=dx<-10;if(direction==='right')valid=dx>10;if(direction==='up')valid=dy<-10;if(direction==='down')valid=dy>10;if(!valid)return;var primary=(direction==='left'||direction==='right')?Math.abs(dx):Math.abs(dy);var secondary=(direction==='left'||direction==='right')?Math.abs(dy):Math.abs(dx);var score=primary*2+secondary;if(score<bestScore){bestScore=score;best=e;}});if(best){best.focus();var main=$('#main');if(main&&main.contains(best)){var br=best.getBoundingClientRect(),mr=main.getBoundingClientRect();if(br.bottom>mr.bottom)main.scrollTop+=br.bottom-mr.bottom+30;if(br.top<mr.top)main.scrollTop-=mr.top-br.top+30;}}}

  document.addEventListener('keydown',function(ev){var k=ev.keyCode||ev.which;var key=k===37?'left':k===38?'up':k===39?'right':k===40?'down':k===13?'enter':k===27?'back':k===10009?'back':'';if(key==='left'||key==='right'||key==='up'||key==='down'){ev.prevent.preventDefault;ev.preventDefault();moveFocus(key);return;}if(key==='back'){ev.preventDefault();if(state.player)closePlayer();else if(state.modal)closeModal(true);else if(state.destination!=='home')setDestination('home');return;}if(key==='enter'){var el=document.activeElement;if(el&&el.tagName==='INPUT'){return;}if(el&&el.classList.contains('focusable')){ev.preventDefault();el.click();}}});
  document.addEventListener('focusin',function(e){var el=e.target;if(el&&el.classList&&el.classList.contains('focusable')){ $$('.focusable.focused').forEach(function(x){x.classList.remove('focused');});el.classList.add('focused');}});

  document.addEventListener('click', function (e) {
    var dest = e.target.closest('[data-destination]');
    if (dest) { setDestination(dest.dataset.destination); return; }
    var brand = e.target.closest('[data-nav="brand"]');
    if (brand) { setDestination('home'); return; }
    var actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;

    switch (actionEl.dataset.action) {
      case 'closeModal': closeModal(true); break;
      case 'retryPair': closeModal(false); openPairing(); break;
      case 'company':
        var company = actionEl.dataset.company;
        setDestination('library');
        if (company === 'TODAS') {
          state.selectedCompany = 'TODAS';
          state.selectedYear = 0;
          render();
        } else {
          loadCompany(company);
        }
        break;
      case 'year':
        state.selectedYear = Number(actionEl.dataset.year || 0);
        render();
        break;
      case 'event': openEvent(actionEl.dataset.id); break;
      case 'product': openProduct(actionEl.dataset.id); break;
      case 'checkout': startCheckout(actionEl.dataset.id); break;
      case 'owned': watchEvent(actionEl.dataset.id); break;
      case 'playEvent': playLibrary(actionEl.dataset.id); break;
      case 'heroWatch':
        var hero = heroProduct();
        if (hero && state.owned.some(function (x) { return x.eventId === hero.eventId || x.id === hero.eventId; })) watchEvent(hero.eventId || hero.id);
        else setDestination('watch');
        break;
      case 'heroStore': setDestination('store'); break;
      case 'goStore': setDestination('store'); break;
      case 'refreshAccess': refreshAccess(); break;
      case 'disconnect': revoke(); break;
      case 'checkUpdate': checkUpdate(); break;
      case 'reloadApp': location.reload(true); break;
      case 'clearSearch': state.search = ''; render(); break;
      case 'closePlayer': closePlayer(); break;
      case 'playPause':
        var video = $('#tvVideo');
        if (video) video.paused ? video.play() : video.pause();
        break;
    }
  });

  var search=$('#main');search.addEventListener('input',function(e){if(e.target.id==='search'){state.search=e.target.value;clearTimeout(search._t);search._t=setTimeout(render,180);}});

  $$('.navitem').forEach(function(b){b.addEventListener('click',function(){setDestination(b.dataset.destination);});});

  if(!state.token){
    openPairing();
    loadAll();
  }else{
    loadAll();
  }
  setInterval(loadAccess,30000);
  setInterval(checkUpdateSilent,5*60*1000);
  function checkUpdateSilent(){fetch('version.json?cb='+Date.now(),{cache:'no-store'}).then(function(r){return r.json();}).then(function(v){if(v.version&&v.version!==VERSION){var root=$('#modalRoot');if(!root.querySelector('.updateBanner'))root.insertAdjacentHTML('beforeend','<div class="updateBanner"><h3>Atualização disponível</h3><p>Versão '+esc(v.version)+'</p><div class="actions"><button class="btn primary focusable" data-action="reloadApp">ATUALIZAR AGORA</button><button class="btn secondary focusable" data-action="closeModal">DEPOIS</button></div></div>');}}).catch(function(){});}

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(function () {});
  }

  function loadCompany(company) {
    if (!company || company === 'TODAS') { state.selectedCompany = 'TODAS'; state.selectedYear = 0; render(); return; }
    state.selectedCompany = company;
    state.selectedYear = 0;
    var key = company.toLowerCase();
    if (state.companyEvents[key]) { render(); return; }
    state.companyLoading = true;
    render();
    http(LIBRARY + '/' + encodeURIComponent(key) + '.json').then(function (d) {
      var episodes = d.catalogue && d.catalogue.episodes ? d.catalogue.episodes : [];
      var events = [];
      episodes.forEach(function (row) {
        var event = eventFrom(row, company);
        if (event && event.source) events.push(event);
      });
      events.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
      state.companyEvents[key] = events;
      state.companyLoading = false;
      render();
    }).catch(function (error) {
      state.companyLoading = false;
      state.companyEvents[key] = [];
      toast(error.message || 'Não foi possível carregar esta companhia');
      render();
    });
  }

  function artworkUrl(url) {
    url = String(url || '').trim();
    if (!/^https?:\/\//i.test(url)) return '';
    if (/archive\.org/i.test(url) || /upload\.wikimedia\.org/i.test(url)) {
      return 'https://wsrv.nl/?url=' + encodeURIComponent(url) + '&w=600&h=338&fit=cover&output=webp&q=82';
    }
    return url;
  }

  function artworkImage(url, label) {
    var source = artworkUrl(url);
    var fallback = esc(label || 'JOJO TV');
    if (!source) {
      return '<div class="artFallback"><span>' + fallback + '</span></div>';
    }
    return '<img class="artImage" src="' + esc(source) + '" alt="' + fallback + '" loading="lazy" onerror="this.onerror=null;this.parentNode.classList.add(\'artMissing\');this.remove();"><span class="artFallback"><b>' + fallback + '</b></span>';
  }
})();
