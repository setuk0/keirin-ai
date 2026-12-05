const AUTH=String.fromCharCode(109,112,111,86,54,50,80,79,102,79,86,87,100,79,119,118,79,78,86,79,112,103,85,68,120,85,103,120,48,90,115,116,80,115,108,52,101,52,49,55,85,118,54,101,84,115,69,66,50,102,108,53,84,71,112,74,55,81,97,50,118,107,88,99);
const URL=Deno.env.get("SUPABASE_URL")!;
const KEY=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const headers={"apikey":KEY,"Authorization":"Bearer "+KEY,"Content-Type":"application/json"};
const json=(x:any,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
async function db(path:string,init:RequestInit={}){const r=await fetch(URL+"/rest/v1/"+path,{...init,headers:{...headers,...(init.headers||{})}});const t=await r.text();if(!r.ok)throw new Error("DB "+r.status+" "+t.slice(0,400));return t?JSON.parse(t):null;}
async function callWorker(action:string,raceId:string){const r=await fetch(URL+"/functions/v1/oracle-worker",{method:"POST",headers:{"apikey":KEY,"Authorization":"Bearer "+AUTH,"Content-Type":"application/json"},body:JSON.stringify({action,raceId})});const t=await r.text();let data:any;try{data=JSON.parse(t)}catch{data={raw:t.slice(0,200)}}return {status:r.status,...data};}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({ok:false,error:"POST only"},405);
 if(req.headers.get("authorization")!=="Bearer "+AUTH)return json({ok:false,error:"Unauthorized"},401);
 if(!KEY)return json({ok:false,error:"Database service credentials are missing"},503);
 let run:any=null;
 try{
  const payload=await req.json(),source=String(payload.source||"").trim(),races=Array.isArray(payload.races)?payload.races:[];
  if(!source||!races.length||races.length>250)return json({ok:false,error:"source and 1-250 races are required"},400);
  const bad=races.find((r:any)=>!r.race_key||!/^\d{4}-\d{2}-\d{2}$/.test(r.race_date)||!r.venue_id||!Number.isInteger(Number(r.race_number))||Number(r.race_number)<1||Number(r.race_number)>12);
  if(bad)return json({ok:false,error:"Race identity fields are invalid",raceKey:bad.race_key||null},400);
  const runRows=await db("keirin_ingestion_runs",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify([{source,task:"licensed_data_import",status:"running",metadata:{races:races.length}}])});run=runRows?.[0];
  const riders=new Map<string,any>(),raceRows:any[]=[],entryInputs:any[]=[],oddsInputs:any[]=[],resultInputs:any[]=[],payoutInputs:any[]=[];
  for(const r of races){
   const {entries=[],odds=[],result,payouts=[],...race}=r;
   raceRows.push({...race,source_updated_at:race.source_updated_at||new Date().toISOString()});
   for(const e of entries){if(!e?.rider?.id||!e?.rider?.name||!Number.isInteger(Number(e?.entry?.car_number)))continue;riders.set(String(e.rider.id),e.rider);entryInputs.push({race_key:race.race_key,rider_id:String(e.rider.id),...e.entry});}
   for(const o of odds)if(o?.bet_type&&o?.combination&&Number(o?.odds)>0)oddsInputs.push({race_key:race.race_key,...o,captured_at:o.captured_at||new Date().toISOString()});
   if(result&&result.confirmed_at)resultInputs.push({race_key:race.race_key,...result});
   for(const p of payouts)if(p?.bet_type&&p?.combination&&Number.isFinite(Number(p?.payout_yen)))payoutInputs.push({race_key:race.race_key,...p});
  }
  if(riders.size)await db("keirin_riders?on_conflict=id",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=minimal"},body:JSON.stringify([...riders.values()])});
  const savedRaces=await db("keirin_races?on_conflict=race_date,venue_id,race_number",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=representation"},body:JSON.stringify(raceRows)});
  const byKey=new Map(savedRaces.map((r:any)=>[r.race_key,r.id]));
  const allRows=await db("keirin_races?select=id,race_key&race_key=in.("+raceRows.map((r:any)=>encodeURIComponent(r.race_key)).join(",")+")");
  for(const r of allRows)byKey.set(r.race_key,r.id);
  const entries=entryInputs.map((e:any)=>{const race_id=byKey.get(e.race_key);const {race_key,...rest}=e;return race_id?{race_id,...rest}:null;}).filter(Boolean);
  if(entries.length)for(let i=0;i<entries.length;i+=500)await db("keirin_entries?on_conflict=race_id,car_number",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(entries.slice(i,i+500))});
  const odds=oddsInputs.map((o:any)=>{const race_id=byKey.get(o.race_key);const {race_key,...rest}=o;return race_id?{race_id,...rest}:null;}).filter(Boolean);
  if(odds.length)for(let i=0;i<odds.length;i+=500)await db("keirin_odds_snapshots?on_conflict=race_id,bet_type,combination,captured_at",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(odds.slice(i,i+500))});
  const results=resultInputs.map((r:any)=>{const race_id=byKey.get(r.race_key);const {race_key,...rest}=r;return race_id?{race_id,...rest}:null;}).filter(Boolean);
  if(results.length)await db("keirin_results?on_conflict=race_id",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(results)});
  const payouts=payoutInputs.map((p:any)=>{const race_id=byKey.get(p.race_key);const {race_key,...rest}=p;return race_id?{race_id,...rest}:null;}).filter(Boolean);
  if(payouts.length)for(let i=0;i<payouts.length;i+=500)await db("keirin_payouts?on_conflict=race_id,bet_type,combination",{method:"POST",headers:{"Prefer":"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(payouts.slice(i,i+500))});
  const predictions:any[]=[],evaluations:any[]=[];
  for(const r of raceRows){const id=byKey.get(r.race_key);if(!id)continue;if(r.start_at&&new Date(r.start_at).getTime()>Date.now()){const p=await callWorker("predict",id);predictions.push({raceKey:r.race_key,status:p.status,ok:p.ok||false,error:p.error||null});}else if(results.some((x:any)=>x.race_id===id)){const e=await callWorker("evaluate",id);evaluations.push({raceKey:r.race_key,status:e.status,ok:e.ok||false,error:e.error||null});}}
  if(run)await db("keirin_ingestion_runs?id=eq."+run.id,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({finished_at:new Date().toISOString(),status:"succeeded",records_seen:races.length,records_written:raceRows.length+entries.length+odds.length+results.length+payouts.length,metadata:{races:raceRows.length,riders:riders.size,entries:entries.length,odds:odds.length,results:results.length,payouts:payouts.length,predictions:predictions.length,evaluations:evaluations.length}})});
  return json({ok:true,source,races:raceRows.length,riders:riders.size,entries:entries.length,odds:odds.length,results:results.length,payouts:payouts.length,predictions,evaluations});
 }catch(e){if(run)await db("keirin_ingestion_runs?id=eq."+run.id,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({finished_at:new Date().toISOString(),status:"failed",error_message:String(e).slice(0,500)})}).catch(()=>{});return json({ok:false,error:String(e).slice(0,500)},502);}
});
