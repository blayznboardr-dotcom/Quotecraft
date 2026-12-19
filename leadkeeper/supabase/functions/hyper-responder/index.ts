// LeadKeeper Stripe sandbox webhook.
// Deploy in Supabase as "hyper-responder", with Verify JWT with legacy secret OFF.
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_...), STRIPE_SECRET_KEY (sk_test_...)
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be available to this function.
// Never expose these secrets in GitHub or browser code.
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const env=(name:string)=>{const v=Deno.env.get(name);if(!v)throw Error("Missing server configuration: "+name);return v};
const encoder=new TextEncoder();
function equal(a:string,b:string){if(a.length!==b.length)return false;let mismatch=0;for(let i=0;i<a.length;i++)mismatch|=a.charCodeAt(i)^b.charCodeAt(i);return mismatch===0}
async function verifyStripe(payload:string,signature:string,secret:string){
  const parts=signature.split(",").map(x=>x.trim().split("="));
  const timestamp=parts.find(p=>p[0]==="t")?.[1];
  const signatures=parts.filter(p=>p[0]==="v1").map(p=>p[1]);
  if(!timestamp||!/^\d+$/.test(timestamp)||!signatures.length)return false;
  if(Math.abs(Date.now()/1000-Number(timestamp))>300)return false;
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const bytes=new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode(timestamp+"."+payload)));
  const expected=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  return signatures.some(s=>equal(s,expected));
}
async function stripeGet(path:string){
  const res=await fetch("https://api.stripe.com/v1/"+path,{headers:{authorization:"Bearer "+env("STRIPE_SECRET_KEY")}});
  const data=await res.json();
  if(!res.ok)throw Error("Stripe lookup failed ("+res.status+")");
  return data;
}
async function db(method:string,path:string,body?:unknown){
  const url=env("SUPABASE_URL");
  const key=env("SUPABASE_SERVICE_ROLE_KEY");
  const res=await fetch(url+"/rest/v1/"+path,{
    method,headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json",prefer:"return=representation,resolution=merge-duplicates"},
    ...(body===undefined?{}:{body:JSON.stringify(body)})
  });
  if(!res.ok)throw Error("Subscription database update failed ("+res.status+"): "+(await res.text()).slice(0,250));
  const raw=await res.text();return raw?JSON.parse(raw):null;
}
const statuses=new Set(["incomplete","incomplete_expired","trialing","active","past_due","canceled","unpaid","paused"]);
function strId(value:unknown):string|null{return typeof value==="string"?value:(value&&typeof value==="object"&&"id" in value&&typeof value.id==="string"?value.id:null)}
function validUuid(value:unknown):value is string{return typeof value==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)}
// A single entitlement row is retained per user. Reconcile all Stripe subscriptions
// for the account instead of allowing an old cancellation event to revoke newer access.
async function syncSubscription(id:string,checkoutUserId?:string){
  const changed=await stripeGet("subscriptions/"+encodeURIComponent(id));
  if(!statuses.has(changed.status))throw Error("Unexpected Stripe subscription status");
  const customerId=strId(changed.customer);
  const metaUserId=changed.metadata?.supabase_user_id;
  if(checkoutUserId&&metaUserId&&checkoutUserId!==metaUserId)throw Error("Checkout user mismatch");
  let userId=validUuid(metaUserId)?metaUserId:null;
  if(!userId&&validUuid(checkoutUserId))userId=checkoutUserId;
  if(!userId){
    const rows=await db("GET","subscriptions?select=user_id&stripe_subscription_id=eq."+encodeURIComponent(id)+"&limit=1");
    userId=rows?.[0]?.user_id||null;
  }
  if(!validUuid(userId)||!customerId)throw Error("No verified account/customer mapping for subscription");

  // Only subscriptions explicitly associated with this account are eligible.
  // Older Stripe subscriptions without metadata are eligible only if their
  // ID is already recorded in our database.
  const previous=await db("GET","subscriptions?select=stripe_subscription_id,stripe_customer_id&user_id=eq."+encodeURIComponent(userId)+"&limit=1");
  const recordedId=previous?.[0]?.stripe_subscription_id;
  if(!validUuid(metaUserId)&&id!==recordedId&&checkoutUserId!==userId)throw Error("Unmapped Stripe subscription");

  // Search across Stripe customers, because separate checkout sessions can
  // create distinct customer objects for the same authenticated Supabase user.
  // Only exact server-verified user metadata or the previously recorded ID
  // qualifies a subscription for this account.
  const escapedUserId=userId.replace(/'/g,"\\'");
  const query=encodeURIComponent("metadata['supabase_user_id']:'"+escapedUserId+"'");
  const search=await stripeGet("subscriptions/search?query="+query+"&limit=100");
  if(search.has_more)throw Error("Stripe subscription search requires pagination");
  const byId=new Map<string,any>();
  for(const sub of search.data||[]){
    if(sub.metadata?.supabase_user_id===userId)byId.set(sub.id,sub);
  }
  // Search indexing is eventually consistent. Always fetch the triggering
  // subscription and the recorded subscription directly as well.
  if(validUuid(metaUserId)||checkoutUserId===userId)byId.set(id,changed);
  if(recordedId){
    const recorded=recordedId===id?changed:await stripeGet("subscriptions/"+encodeURIComponent(recordedId));
    if(!recorded.metadata?.supabase_user_id||recorded.metadata.supabase_user_id===userId)byId.set(recorded.id,recorded);
  }
  if(!byId.has(id))throw Error("Changed subscription not associated with account");
  const candidates=[...byId.values()];
  const period=(sub:any)=>sub.current_period_end??sub.items?.data?.[0]?.current_period_end;
  const entitled=(sub:any)=>["active","trialing"].includes(sub.status)&&
    Number.isFinite(period(sub))&&period(sub)*1000>Date.now();
  // Prefer an active entitlement with the furthest valid period end.
  const ranked=[...candidates].sort((a:any,b:any)=>{
    const aActive=entitled(a)?1:0,bActive=entitled(b)?1:0;
    if(aActive!==bActive)return bActive-aActive;
    return (Number(period(b))||0)-(Number(period(a))||0);
  });
  const chosen=ranked[0];
  if(!chosen)throw Error("No mapped subscriptions found");
  const end=period(chosen);
  await db("POST","subscriptions?on_conflict=user_id",{
    user_id:userId,
    stripe_customer_id:strId(chosen.customer),
    stripe_subscription_id:chosen.id,
    status:chosen.status,
    current_period_end:Number.isFinite(end)?new Date(end*1000).toISOString():null,
    cancel_at_period_end:Boolean(chosen.cancel_at_period_end),
    updated_at:new Date().toISOString()
  });
}

Deno.serve(async(req)=>{
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  let raw:string;
  try{raw=await req.text()}catch{return json({error:"Invalid request"},400)}
  const signature=req.headers.get("stripe-signature")||"";
  let verified=false;
  try{verified=await verifyStripe(raw,signature,env("STRIPE_WEBHOOK_SECRET"))}
  catch(err){console.error("Webhook configuration error",err);return json({error:"Webhook not configured"},503)}
  if(!verified)return json({error:"Invalid Stripe signature"},400);
  let event:any;
  try{event=JSON.parse(raw)}catch{return json({error:"Invalid JSON"},400)}
  if(typeof event?.id!=="string"||typeof event?.type!=="string")return json({error:"Invalid event"},400);
  try{
    // Duplicate deliveries are common. Previously recorded events need no replay.
    // Subscription reconciliation is itself repeat-safe if two deliveries race.
    let alreadyProcessed=false;
    try{
      const seen=await db("GET","stripe_webhook_events?select=stripe_event_id&stripe_event_id=eq."+encodeURIComponent(event.id)+"&limit=1");
      alreadyProcessed=Array.isArray(seen)&&seen.length>0;
    }catch(err){console.error("Webhook event lookup unavailable; continuing safe reconciliation",err instanceof Error?err.message:"unknown")}
    if(alreadyProcessed)return json({received:true,duplicate:true});
    if(event.type==="checkout.session.completed"){
      const session=event.data?.object;
      if(session?.mode==="subscription"&&session?.payment_status!=="unpaid"){
        const subscriptionId=strId(session.subscription);
        const userId=session.client_reference_id;
        if(!subscriptionId||!validUuid(userId))throw Error("Missing verified checkout mapping");
        await syncSubscription(subscriptionId,userId);
      }
    }else if(["customer.subscription.created","customer.subscription.updated","customer.subscription.deleted"].includes(event.type)){
      const subscriptionId=strId(event.data?.object?.id);
      if(!subscriptionId)throw Error("Missing subscription ID");
      await syncSubscription(subscriptionId);
    }
    // Record only after successful processing. A tracking outage must not block
    // subscription reconciliation; failed writes remain visible in function logs.
    try{
      await db("POST","stripe_webhook_events?on_conflict=stripe_event_id",{
        stripe_event_id:event.id,
        received_at:new Date().toISOString()
      });
    }catch(err){console.error("Webhook event tracking unavailable",event.id,err instanceof Error?err.message:"unknown")}
    return json({received:true});
  }catch(err){
    console.error("Stripe webhook processing error",event.id,event.type,err instanceof Error?err.message:"unknown");
    return json({error:"Event processing failed"},500); // Stripe will retry.
  }
});
