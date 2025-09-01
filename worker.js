// AiFutura Pro Relay Worker — v2 (Full)
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    if (method === "OPTIONS") return new Response(null, { headers: corsHeaders() });

    try {
      if (path === "/echo") return json({ ok: true, ts: Date.now() });

      // Orders
      if (path.startsWith("/order/bracket")) {
        const test = path.endsWith("/test"); const body = await readJson(request);
        return await handleBracket(body, env, { test });
      }
      if (path.startsWith("/order")) {
        const test = path.endsWith("/test"); const body = await readJson(request);
        return await handleOrder(body, env, { test });
      }

      // Spot OCO
      if (path === "/spot/oco" || path === "/spot/oco/test") {
        const test = path.endsWith("/test"); const body = await readJson(request);
        return await handleSpotOCO(body, env, { test });
      }

      // Futures settings
      if (path === "/futures/settings") {
        const body = await readJson(request);
        return await handleFuturesSettings(body, env);
      }

      // Balance
      if (path === "/account/balance") {
        const body = await readJson(request);
        return await handleBalance(body, env);
      }

      // Futures positions list
      if (path === "/futures/positions") {
        const body = await readJson(request);
        return await handleFuturesPositions(body, env);
      }

      // Trailing
      if (path === "/futures/trailing/start") {
        const body = await readJson(request);
        return await handleTrailingStart(body, env);
      }
      if (path === "/futures/trailing/stop") {
        const body = await readJson(request);
        return await handleTrailingStop(body, env);
      }
      if (path === "/futures/trailing/list") {
        return await handleTrailingList(env);
      }

      return json({ ok: false, error: "NOT_FOUND" }, 404);
    } catch (e) {
      return json({ ok: false, error: e?.message || String(e) }, 500);
    }
  },
};

/* =============== Utils =============== */
function corsHeaders(){return{"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization"};}
function json(obj,status=200){return new Response(JSON.stringify(obj),{status,headers:{"content-type":"application/json; charset=utf-8",...corsHeaders()}});}
async function readJson(req){const t=await req.text(); if(!t)return{}; try{return JSON.parse(t)}catch{throw new Error("BAD_JSON")}}
let lastOrderTs=0; function antiShock(ms=15000){const now=Date.now(); if(now-lastOrderTs<ms) throw new Error("AntiShock: چند ثانیه صبر کنید"); lastOrderTs=now;}
function riskCheck(amount,min=5,max=100){const a=Number(amount); if(!(a>0))throw new Error("amount invalid"); if(a<min)throw new Error(`کمتر از حداقل (${min})`); if(a>max)throw new Error(`بیشتر از حداکثر (${max})`);}
function toQS(p){return Object.entries(p).filter(([,v])=>v!==undefined&&v!==null).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");}
async function hmacSHA256(secret,payload){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(payload));return[...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,"0")).join("");}

/* =============== Binance =============== */
async function binancePublic(ep,params={},futures=false){const base=futures?"https://fapi.binance.com":"https://api.binance.com";const url=`${base}${ep}?${toQS(params)}`;const r=await fetch(url);const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={raw:t}};if(!r.ok)throw new Error(j?.msg||`HTTP_${r.status}`);return j;}
async function binanceSigned(env,{endpoint,method="POST",params={},futures=false}){const k=env.BINANCE_API_KEY,s=env.BINANCE_API_SECRET;if(!k||!s)throw new Error("Binance keys missing");const full={...params,timestamp:Date.now(),recvWindow:5000};const q=toQS(full);const sig=await hmacSHA256(s,q);const base=futures?"https://fapi.binance.com":"https://api.binance.com";const url=`${base}${endpoint}?${q}&signature=${sig}`;const r=await fetch(url,{method,headers:{"X-MBX-APIKEY":k}});const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={raw:t}};if(!r.ok)throw new Error(j?.msg||`HTTP_${r.status}`);return j;}

/* =============== XT =============== */
async function xtCall(env,{endpoint,method="POST",body={}}){if(env.XT_LIVE!=="1")return{ok:true,simulated:true,note:"XT simulated (set XT_LIVE=1)"};const k=env.XT_API_KEY,s=env.XT_SECRET_KEY;if(!k||!s)throw new Error("XT keys missing");const ts=Date.now();const qs=toQS({...body,timestamp:ts});const sig=await hmacSHA256(s,qs);const url=`https://sapi.xt.com${endpoint}`;const r=await fetch(url,{method,headers:{"xt-validate-algorithms":"HmacSHA256","xt-validate-appkey":k,"xt-validate-timestamp":ts.toString(),"xt-validate-signature":sig,"content-type":"application/json"},body:method==="GET"?undefined:JSON.stringify(body)});const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={raw:t}};if(!r.ok)throw new Error(j?.msg||`XT_HTTP_${r.status}`);return j;}

/* =============== CoinEx =============== */
async function coinexCall(env,{endpoint,method="POST",body={}}){if(env.COINEX_LIVE!=="1")return{ok:true,simulated:true,note:"CoinEx simulated (set COINEX_LIVE=1)"};const k=env.COINEX_API_KEY,s=env.COINEX_API_SECRET;if(!k||!s)throw new Error("CoinEx keys missing");const tonce=Date.now();const q=toQS(body);const signStr=(q?q+"&":"")+`access_id=${k}&tonce=${tonce}&secret_key=${s}`;const signature=(await hmacSHA256(s,signStr)).toUpperCase();const url=`https://api.coinex.com${endpoint}`;const r=await fetch(url,{method,headers:{"X-COINEX-KEY":k,"X-COINEX-SIGN":signature,"Content-Type":"application/json","X-COINEX-TONCE":tonce.toString()},body:method==="GET"?undefined:JSON.stringify(body)});const t=await r.text();let j;try{j=JSON.parse(t)}catch{j={raw:t}};if(!r.ok)throw new Error(j?.message||`COINEX_HTTP_${r.status}`);return j;}

/* =============== Handlers =============== */
async function handleOrder(body, env, { test }) {
  antiShock();
  const {exchange="Binance",market="spot",symbol,side="BUY",quoteOrderQty=10,quantity,minAmt=5,maxAmt=100}=body||{};
  if(!symbol)throw new Error("symbol required");
  riskCheck(quoteOrderQty??quantity,minAmt,maxAmt);
  if(test)return json({ok:true,simulated:true,exchange,market,symbol,side});

  if(exchange==="Binance"){
    if(market==="spot"){
      const params={symbol,side,type:"MARKET"}; if(quantity)params.quantity=quantity; else params.quoteOrderQty=quoteOrderQty;
      const out=await binanceSigned(env,{endpoint:"/api/v3/order",params}); return json({ok:true,exchange,market,raw:out});
    }else{
      let qty=quantity; if(!qty){const tk=await binancePublic("/fapi/v1/ticker/price",{symbol},true);const px=Number(tk.price);qty=Number((Number(quoteOrderQty)/px).toFixed(6));}
      const out=await binanceSigned(env,{endpoint:"/fapi/v1/order",futures:true,params:{symbol,side,type:"MARKET",quantity:qty}}); return json({ok:true,exchange,market,raw:out});
    }
  }
  if(exchange==="XT"){
    const ep=market==="spot"?"/v4/order":"/futures/order";
    const out=await xtCall(env,{endpoint:ep,body:{symbol,side,type:"market",amount:quoteOrderQty,quantity}});
    return json({ok:true,exchange,market,raw:out});
  }
  if(exchange==="CoinEx"){
    const ep=market==="spot"?"/v2/spot/order":"/v2/futures/order";
    const out=await coinexCall(env,{endpoint:ep,body:{market:symbol,type:"market",side:side.toLowerCase(),amount:quoteOrderQty,quantity}});
    return json({ok:true,exchange,market,raw:out});
  }
  throw new Error("Unknown exchange");
}

async function handleBracket(body, env, { test }) {
  antiShock();
  const {exchange="Binance",symbol,side="BUY",entryType="MARKET",limitPrice,quoteUSDT=10,leverage=10,marginType="cross",tpPercent=0,slPercent=0,minAmt=5,maxAmt=100}=body||{};
  if(!symbol)throw new Error("symbol required");
  riskCheck(quoteUSDT,minAmt,maxAmt);
  if(test)return json({ok:true,simulated:true,exchange,symbol,side});

  if(exchange==="Binance"){
    await binanceSigned(env,{endpoint:"/fapi/v1/leverage",futures:true,params:{symbol,leverage}});
    await binanceSigned(env,{endpoint:"/fapi/v1/marginType",futures:true,params:{symbol,marginType:marginType.toLowerCase()==="isolated"?"ISOLATED":"CROSSED"}});
    const tk=await binancePublic("/fapi/v1/ticker/price",{symbol},true); const px=Number(tk.price);
    const qty=Number((Number(quoteUSDT)/px).toFixed(6));
    const entry=await binanceSigned(env,{endpoint:"/fapi/v1/order",futures:true,params:{symbol,side,type:entryType==="LIMIT"?"LIMIT":"MARKET",quantity:qty,timeInForce:entryType==="LIMIT"?"GTC":undefined,price:entryType==="LIMIT"?limitPrice:undefined,newClientOrderId:"aif-entry-"+Date.now()}});
    let tpOrder=null, slOrder=null;
    if(tpPercent>0){
      const tp= side==="BUY"? px*(1+tpPercent/100): px*(1-tpPercent/100);
      tpOrder=await binanceSigned(env,{endpoint:"/fapi/v1/order",futures:true,params:{symbol,side:side==="BUY"?"SELL":"BUY",type:"TAKE_PROFIT_MARKET",stopPrice:+tp.toFixed(6),reduceOnly:true,newClientOrderId:"aif-tp-"+Date.now()}});
    }
    if(slPercent>0){
      const sl= side==="BUY"? px*(1-slPercent/100): px*(1+slPercent/100);
      slOrder=await binanceSigned(env,{endpoint:"/fapi/v1/order",futures:true,params:{symbol,side:side==="BUY"?"SELL":"BUY",type:"STOP_MARKET",stopPrice:+sl.toFixed(6),reduceOnly:true,newClientOrderId:"aif-sl-"+Date.now()}});
    }
    return json({ok:true,exchange,entry,tpOrder,slOrder});
  }
  if(exchange==="XT"){
    const out=await xtCall(env,{endpoint:"/futures/order",body:{symbol,side,type:entryType.toLowerCase(),leverage,marginType,amount:quoteUSDT,price:limitPrice}});
    return json({ok:true,exchange,raw:out});
  }
  if(exchange==="CoinEx"){
    const out=await coinexCall(env,{endpoint:"/v2/futures/order",body:{market:symbol,type:entryType.toLowerCase(),side:side.toLowerCase(),leverage,amount:quoteUSDT,price:limitPrice}});
    return json({ok:true,exchange,raw:out});
  }
  throw new Error("Unknown exchange");
}

async function handleSpotOCO(body, env, { test }) {
  const { exchange="Binance", symbol, quantity=0.001, tpPercent=2, slPercent=1 } = body||{};
  if (!symbol) throw new Error("symbol required");
  if (test) return json({ ok: true, simulated: true, exchange, symbol });

  if (exchange === "Binance") {
    const t = await binancePublic("/api/v3/ticker/price", { symbol }, false);
    const px = Number(t.price);
    const tp = +(px*(1+tpPercent/100)).toFixed(2);
    const sl = +(px*(1-slPercent/100)).toFixed(2);
    const stopLimit = +(sl*0.999).toFixed(2);
    const params = {
      symbol, side:"SELL", quantity, price: tp,
      stopPrice: sl, stopLimitPrice: stopLimit, stopLimitTimeInForce:"GTC",
      listClientOrderId: "aif-oco-"+Date.now(),
    };
    const out = await binanceSigned(env,{endpoint:"/api/v3/order/oco",params});
    return json({ ok:true, raw: out });
  }
  if (exchange === "XT" || exchange === "CoinEx") {
    return json({ ok:true, simulated:true, note:"OCO live برای این صرافی در نسخه بعدی اضافه می‌شود." });
  }
  throw new Error("Unknown exchange");
}

async function handleFuturesSettings(body, env) {
  const { exchange="Binance", symbol, leverage=10, marginType="cross" } = body||{};
  if(!symbol) throw new Error("symbol required");
  if(exchange==="Binance"){
    const a=await binanceSigned(env,{endpoint:"/fapi/v1/leverage",futures:true,params:{symbol,leverage}});
    const b=await binanceSigned(env,{endpoint:"/fapi/v1/marginType",futures:true,params:{symbol,marginType:marginType.toLowerCase()==="isolated"?"ISOLATED":"CROSSED"}});
    return json({ok:true,data:{leverage:a?.leverage,marginType}});
  }
  if(exchange==="XT"){
    const out=await xtCall(env,{endpoint:"/futures/settings",body:{symbol,leverage,marginType}});
    return json({ok:true,raw:out});
  }
  if(exchange==="CoinEx"){
    const out=await coinexCall(env,{endpoint:"/v2/futures/settings",body:{market:symbol,leverage,marginType}});
    return json({ok:true,raw:out});
  }
  throw new Error("Unknown exchange");
}

async function handleBalance(body, env) {
  const { exchange="Binance", asset="USDT" } = body||{};
  if(exchange==="Binance"){
    const spot=await binanceSigned(env,{endpoint:"/api/v3/account",method:"GET",params:{}});
    const b=(spot.balances||[]).find(x=>x.asset===asset); const spotFree=b?Number(b.free):0;
    const fut=await binanceSigned(env,{endpoint:"/fapi/v2/account",method:"GET",futures:true,params:{}});
    const futFree=Number(fut.availableBalance||0);
    return json({ok:true,data:{spotFree,futuresFree:futFree,totalUSDT:spotFree+futFree}});
  }
  if(exchange==="XT"){
    const out=await xtCall(env,{endpoint:"/v4/balances",method:"POST",body:{}});
    return json({ok:true,raw:out});
  }
  if(exchange==="CoinEx"){
    const out=await coinexCall(env,{endpoint:"/v2/assets",method:"POST",body:{}});
    return json({ok:true,raw:out});
  }
  throw new Error("Unknown exchange");
}

async function handleFuturesPositions(body, env){
  const { exchange="Binance" } = body||{};
  if(exchange==="Binance"){
    const pr=await binanceSigned(env,{endpoint:"/fapi/v2/positionRisk",method:"GET",futures:true,params:{}});
    const items=(Array.isArray(pr)?pr:[]).filter(p=>Number(p.positionAmt)!==0).map(p=>({
      symbol:p.symbol, positionAmt:+p.positionAmt, entryPrice:+p.entryPrice, markPrice:+p.markPrice,
      leverage:+p.leverage, unrealizedProfit:+p.unRealizedProfit, marginType:p.marginType
    }));
    return json({ok:true,items});
  }
  if(exchange==="XT"||exchange==="CoinEx"){
    return json({ok:true,simulated:true,note:"positions live برای این صرافی در نسخه بعدی اضافه می‌شود.",items:[]});
  }
  throw new Error("Unknown exchange");
}

/* =============== Trailing / Break-even with Cron + KV =============== */
export async function scheduled(event, env, ctx) {
  const list = await env.TRAIL_KV?.list({ prefix: "trail:" });
  if (!list) return;
  for (const k of list.keys) ctx.waitUntil(runTrailingForKey(k.name, env));
}

async function handleTrailingStart(body, env){
  const { exchange="Binance", symbol, side="BUY", distancePct=0.8, pollSec=30, bePercent=0.8, minAmt=5, maxAmt=100 } = body||{};
  if(!symbol)throw new Error("symbol required");
  const key=`trail:${exchange}:${symbol}`;
  const cfg={exchange,symbol,side,distancePct,pollSec,bePercent,minAmt,maxAmt,enabled:true,createdAt:Date.now()};
  await env.TRAIL_KV.put(key, JSON.stringify(cfg));
  return json({ok:true,saved:cfg});
}
async function handleTrailingStop(body, env){
  const { exchange="Binance", symbol } = body||{};
  if(!symbol)throw new Error("symbol required");
  await env.TRAIL_KV.delete(`trail:${exchange}:${symbol}`);
  return json({ok:true,stopped:{exchange,symbol}});
}
async function handleTrailingList(env){
  const list=await env.TRAIL_KV?.list({prefix:"trail:"})||{keys:[]};
  const items=[]; for(const k of list.keys){const v=await env.TRAIL_KV.get(k.name); if(v)items.push(JSON.parse(v));}
  return json({ok:true,items});
}

async function runTrailingForKey(kname, env){
  try{
    const raw=await env.TRAIL_KV.get(kname); if(!raw) return;
    const cfg=JSON.parse(raw); if(!cfg.enabled) return;
    const { exchange, symbol, distancePct, bePercent, minAmt, maxAmt } = cfg;
    if(exchange!=="Binance") return; // فعلاً بایننس

    const pr=await binanceSigned(env,{endpoint:"/fapi/v2/positionRisk",method:"GET",futures:true,params:{symbol}});
    const p=Array.isArray(pr)?pr.find(x=>x.symbol===symbol)||pr[0]:pr;
    const amt=Number(p?.positionAmt||0); if(amt===0) return;
    const entry=Number(p.entryPrice), mark=Number(p.markPrice); if(!(mark>0&&entry>0)) return;
    const isLong=amt>0, dist=distancePct/100.0;
    const gainPct=isLong?((mark-entry)/entry)*100:((entry-mark)/entry)*100;
    let newSL;
    if(bePercent>0 && gainPct>=bePercent){ newSL=entry; }
    else{
      if(isLong){ const trailBase=mark*(1-dist); newSL=Math.max(trailBase, entry*(1-dist)); }
      else { const trailBase=mark*(1+dist); newSL=Math.min(trailBase, entry*(1+dist)); }
    }
    await placeOrAdjustSL_Binance(env,{symbol,isLong,stopPrice:+Number(newSL).toFixed(6),minAmt,maxAmt});
  }catch(e){/* ignore per key */}
}

async function placeOrAdjustSL_Binance(env,{symbol,isLong,stopPrice,minAmt=5,maxAmt=100}){
  const pr=await binanceSigned(env,{endpoint:"/fapi/v2/positionRisk",method:"GET",futures:true,params:{symbol}});
  const p=Array.isArray(pr)?pr.find(x=>x.symbol===symbol)||pr[0]:pr;
  const amt=Math.abs(Number(p?.positionAmt||0)); if(!(amt>0)) return;
  const tk=await binancePublic("/fapi/v1/ticker/price",{symbol},true); const px=Number(tk.price);
  const notion=amt*px; if(notion<minAmt||notion>maxAmt) return;
  const side=isLong?"SELL":"BUY";
  const params={symbol,side,type:"STOP_MARKET",stopPrice:+Number(stopPrice).toFixed(6),reduceOnly:true,newClientOrderId:"aif-trail-"+Date.now()};
  await binanceSigned(env,{endpoint:"/fapi/v1/order",futures:true,params});
}