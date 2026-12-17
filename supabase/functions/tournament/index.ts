import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-admin-key","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const enc=new TextEncoder();
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s)))).map(x=>x.toString(16).padStart(2,"0")).join("");
const token=()=>{const b=new Uint8Array(32);crypto.getRandomValues(b);return Array.from(b,x=>x.toString(16).padStart(2,"0")).join("")};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:cors});
const MAPS=["Ancient","Anubis","Cache","Cobblestone","Dust II","Inferno","Mirage","Nuke","Overpass","Train","Vertigo"];
const minMaps={BO1:1,BO3:5,BO5:7} as const;
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 try{
  const db=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
  const body=await req.json(),action=body.action;
  if(action==="create"){
   const admin=Deno.env.get("TOURNAMENT_ADMIN_KEY")||"";
   if(!admin||req.headers.get("x-admin-key")!==admin)return reply({error:"Érvénytelen admin kulcs."},401);
   const {teamA,teamB,format,maps,server,first}=body;
   if(typeof teamA!=="string"||typeof teamB!=="string"||!teamA.trim()||!teamB.trim()||teamA.trim().toLowerCase()===teamB.trim().toLowerCase())return reply({error:"Adj meg két különböző csapatnevet."},400);
   if(!["BO1","BO3","BO5"].includes(format)||!Array.isArray(maps)||maps.length<minMaps[format as keyof typeof minMaps]||maps.length>7||new Set(maps).size!==maps.length||maps.some((m:string)=>!MAPS.includes(m)))return reply({error:"Érvénytelen formátum vagy pályakészlet."},400);
   if(![1,2].includes(server)||!["A","B"].includes(first))return reply({error:"Érvénytelen szerver vagy kezdő csapat."},400);
   const a=token(),b=token();
   const serverConnect=server===1?Deno.env.get("SERVER_1_CONNECT"):Deno.env.get("SERVER_2_CONNECT");
   if(!serverConnect)return reply({error:"A kiválasztott szerver connect címe még nincs beállítva."},503);
   const state={teamA:teamA.trim(),teamB:teamB.trim(),format,maps,server:{name:server===1?(Deno.env.get("SERVER_1_NAME")||"Tournament Server 1"):(Deno.env.get("SERVER_2_NAME")||"Tournament Server 2"),connect:serverConnect},first,actions:[],complete:false,resultMaps:[]};
   const {data,error}=await db.from("tournament_matches").insert({state,admin_key_hash:await hash(admin),captain_a_hash:await hash(a),captain_b_hash:await hash(b)}).select("id").single();
   if(error)throw error;
   const base=Deno.env.get("TOURNAMENT_PUBLIC_URL")||"https://connect.szamarszervers.eu";
   return reply({id:data.id,inviteA:base+"/bkt-matchroom-6f92c1/?invite="+a,inviteB:base+"/bkt-matchroom-6f92c1/?invite="+b});
  }
  const auth=(req.headers.get("authorization")||"").replace(/^Bearer\\s+/i,"");
  if(!auth)return reply({error:"Hiányzó meghívótoken."},401);
  const digest=await hash(auth);
  const {data,error}=await db.from("tournament_matches").select("*").or("captain_a_hash.eq."+digest+",captain_b_hash.eq."+digest).limit(1).maybeSingle();
  if(error||!data)return reply({error:"Érvénytelen vagy visszavont meghívólink."},401);
  const team=digest===data.captain_a_hash?"A":"B",state=data.state;
  if(action==="state")return reply({match:publicState(state,team)});
  if(action!=="move")return reply({error:"Ismeretlen művelet."},400);
  if(state.complete)return reply({error:"A map veto már lezárult."},409);
  const next=nextMove(state);
  if(!next||next.team!==team)return reply({error:"Most nem a te csapatod következik."},409);
  if(!state.maps.includes(body.map)||state.actions.some((x:any)=>x.map===body.map))return reply({error:"Ez a pálya már nem választható."},409);
  state.actions.push({team,type:next.type,map:body.map,at:new Date().toISOString()});
  const remaining=state.maps.filter((m:string)=>!state.actions.some((x:any)=>x.map===m));
  if(remaining.length===1){state.complete=true;state.resultMaps=makeResult(state,remaining[0])}
  const {data:updated,error:updateError}=await db.from("tournament_matches").update({state}).eq("id",data.id).eq("state",data.state).select("id").maybeSingle();
  if(updateError)throw updateError;
  if(!updated)return reply({error:"A mérkőzés közben frissült. Az állapot automatikusan újratöltődik."},409);
  return reply({match:publicState(state,team)});
 }catch(e){return reply({error:e?.message||"Szerverhiba."},500)}
});
function nextMove(s:any){
 const i=s.actions.length, n=s.maps.length, total=n-1;
 if(i>=total)return null;
 let sequence:string[];
 if(s.format==="BO1")sequence=Array(total).fill("ban");
 else if(s.format==="BO3")sequence=["ban","ban","pick","pick","ban","ban"];
 else sequence=["ban","ban","pick","pick","pick","pick"];
 const type=sequence[i]||"ban";
 return {team:i%2===0?s.first:(s.first==="A"?"B":"A"),type};
}
function makeResult(s:any,decider:string){
 const picks=s.actions.filter((x:any)=>x.type==="pick").map((x:any)=>({map:x.map,type:"pick",team:x.team}));
 return [...picks,{map:decider,type:"decider",team:null}];
}
function publicState(s:any,team:string){
 const next=nextMove(s);
 return {...s,next:next?{...next,canAct:next.team===team}:null,server:s.complete?s.server:undefined};
}
