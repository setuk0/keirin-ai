import { predictRace } from "./engine.ts";
const SECRET = "mpoV62POfOVWdOwvONVOpgUDxUgx0ZstPsl4e417Uv6eTsEB2fl5TGpJ7Qa2vkXc";
const url = Deno.env.get("SUPABASE_URL")!;
const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
const key = keys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
async function db(path:string, options:RequestInit={}) {
  const r = await fetch(url + "/rest/v1/" + path, {...options, headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})}});
  const t = await r.text(); if(!r.ok) throw new Error("DB_"+r.status+"_"+t.slice(0,250)); return t?JSON.parse(t):null;
}
const json=(data:any,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
Deno.serve(async(req:Request)=>{
  if(req.method!=="POST")return json({ok:false,error:"POST only"},405);
  if(req.headers.get("authorization")!=="Bearer "+SECRET)return json({ok:false,error:"Unauthorized"},401);
  try{
    const body=await req.json(), action=String(body.action||""), raceId=String(body.raceId||"");
    if(!/^[0-9a-f-]{36}$/i.test(raceId))return json({ok:false,error:"raceId is invalid"},400);
    if(action==="predict"){
      const races=await db("keirin_races?select=id,start_at,status,source_url&id=eq."+raceId+"&limit=1");
      const race=races[0];if(!race)return json({ok:false,error:"Race not found"},404);
      if(!race.start_at||new Date(race.start_at).getTime()<=Date.now())return json({ok:false,error:"発走時刻が未登録または発走後です。"},409);
      const prior=await db("keirin_predictions?select=id&race_id=eq."+raceId+"&model_version=eq.oracle-baseline-0.1.1&is_pre_race=eq.true&limit=1");
      if(prior.length)return json({ok:false,error:"事前予想はすでに保存されています。",predictionId:prior[0].id},409);
      const entries=await db("keirin_entries?select=car_number,race_points,recent_form,season_stats,line_id,line_position,is_withdrawn,keirin_riders(name,grade,style)&race_id=eq."+raceId);
      const active=entries.filter((e:any)=>!e.is_withdrawn), counts:any={};for(const e of active)if(e.line_id)counts[e.line_id]=(counts[e.line_id]||0)+1;
      const model=active.map((e:any)=>({number:e.car_number,withdrawn:false,lineSize:e.line_id?counts[e.line_id]:1,linePosition:e.line_position||1,stats:{racePoints:e.race_points,winRate:e.season_stats?.winRate??e.season_stats?.win_rate??0,top2Rate:e.season_stats?.top2Rate??e.season_stats?.top2_rate??0,top3Rate:e.season_stats?.top3Rate??e.season_stats?.top3_rate??0,recentFinishes:(Array.isArray(e.recent_form)?e.recent_form:[]).map((x:any)=>typeof x==="number"?x:Number(x.finish??x.rank)).filter(Number.isFinite),style:e.keirin_riders?.style||""}}));
      const odds=await db("keirin_odds_snapshots?select=bet_type,combination,odds,captured_at&race_id=eq."+raceId+"&bet_type=eq.trifecta&order=captured_at.desc&limit=500");
      const latest=new Map<string,any>();for(const o of odds)if(!latest.has(o.combination))latest.set(o.combination,o);
      const result=predictRace(model,[...latest.values()]);
      const saved=await db("keirin_predictions",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify([{race_id:raceId,model_version:result.modelVersion,generated_at:new Date().toISOString(),cutoff_at:race.start_at,status:"published",confidence:result.confidence,explanation:{method:result.method,warnings:result.warnings},feature_snapshot:{rankedRiders:result.rankedRiders},is_pre_race:true}])});
      const predictionId=saved[0].id;
      await db("keirin_prediction_tickets",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify(result.tickets.map((t:any)=>({prediction_id:predictionId,bet_type:"trifecta",combination:t.combination,probability:t.probability,odds:t.odds,expected_return:t.expectedReturn,rank:t.rank,stake_yen:100})))});
      return json({ok:true,predictionId,modelVersion:result.modelVersion,confidence:result.confidence,tickets:result.tickets,warnings:result.warnings},201);
    }
    if(action==="evaluate"){
      const results=await db("keirin_results?select=race_id,confirmed_at,first_place,second_place,third_place,status&race_id=eq."+raceId+"&limit=1");
      const result=results[0];if(!result||result.status!=="confirmed"||!result.first_place||!result.second_place||!result.third_place)return json({ok:false,error:"確定着順がまだ登録されていません。"},409);
      const preds=await db("keirin_predictions?select=id,generated_at,cutoff_at,status&race_id=eq."+raceId+"&is_pre_race=eq.true&status=in.(published,locked)&order=generated_at.asc");
      const evaluated=[];
      for(const p of preds){if(new Date(p.generated_at)>=new Date(result.confirmed_at))continue;if(p.cutoff_at&&new Date(p.generated_at)>=new Date(p.cutoff_at))continue;
        const exists=await db("keirin_evaluations?select=id&prediction_id=eq."+p.id+"&limit=1");if(exists.length)continue;
        const tickets=await db("keirin_prediction_tickets?select=combination,rank,stake_yen&prediction_id=eq."+p.id);if(!tickets.length)continue;
        const winning=[result.first_place,result.second_place,result.third_place].join("-"),hit=tickets.find((t:any)=>t.combination===winning),stake=tickets.reduce((s:number,t:any)=>s+Number(t.stake_yen??100),0);
        const payouts=hit?await db("keirin_payouts?select=payout_yen&race_id=eq."+raceId+"&bet_type=eq.trifecta&combination=eq."+encodeURIComponent(winning)+"&limit=1"):[];
        if(hit&&!payouts.length)continue;const payout=payouts.length?Number(payouts[0].payout_yen):0;
        await db("keirin_evaluations",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify([{prediction_id:p.id,race_id:raceId,evaluated_at:new Date().toISOString(),hit:Boolean(hit),hit_rank:hit?.rank??null,stake_yen:stake,payout_yen:payout,return_rate:stake>0?payout/stake:null,details:{winningCombination:winning,ticketCount:tickets.length,resultConfirmedAt:result.confirmed_at}}])});
        await db("keirin_predictions?id=eq."+p.id,{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"evaluated"})});
        evaluated.push({predictionId:p.id,hit:Boolean(hit),stakeYen:stake,payoutYen:payout});
      }
      return json({ok:true,raceId,evaluatedCount:evaluated.length,evaluated});
    }
    return json({ok:false,error:"Unknown action"},400);
  }catch(e){console.error("oracle-worker",e);return json({ok:false,error:"処理に失敗しました。",detail:String(e).slice(0,300)},502);}
});
