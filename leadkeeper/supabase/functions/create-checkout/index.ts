// LeadClinch: authenticated Stripe Checkout session creator (sandbox).
// Deploy as Supabase Edge Function "create-checkout". Auth is verified in this code.
// Required secrets: STRIPE_SECRET_KEY (sk_test_...), STRIPE_PRICE_ID (price_...).
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase.
const returnPages: Readonly<Record<string,string>> = Object.freeze({
  "https://leadclinch.com":"https://leadclinch.com/leadkeeper/cloud.html",
  "https://www.leadclinch.com":"https://leadclinch.com/leadkeeper/cloud.html",
  "https://blayznboardr-dotcom.github.io":"https://blayznboardr-dotcom.github.io/Quotecraft/leadkeeper/cloud.html"
});
Deno.serve(async(req)=>{
  const origin=req.headers.get("origin")||"";
  const allowed=Object.hasOwn(returnPages,origin);
  const corsHeaders: Record<string,string> = {"vary":"Origin"};
  if(allowed)Object.assign(corsHeaders,{"access-control-allow-origin":origin,"access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"authorization, apikey, content-type"});
  const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store",...corsHeaders}});
  if(!allowed)return json({error:"Origin not allowed"},403);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders});
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  const returnPage=returnPages[origin];
  const auth=req.headers.get("authorization")||"";
  if(!/^Bearer\s+\S+$/.test(auth))return json({error:"Sign in required"},401);
  const supabaseUrl=Deno.env.get("SUPABASE_URL");
  const anonKey=Deno.env.get("SUPABASE_ANON_KEY")||Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const stripeKey=Deno.env.get("STRIPE_SECRET_KEY");
  const priceId=Deno.env.get("STRIPE_PRICE_ID");
  if(!supabaseUrl||!anonKey||!stripeKey||!priceId)return json({error:"Checkout not configured"},503);
  try{
    // Verify the access token against Supabase Auth, never trust a user ID from the browser.
    const verify=await fetch(supabaseUrl+"/auth/v1/user",{headers:{apikey:anonKey,authorization:auth}});
    if(!verify.ok)return json({error:"Session expired. Please sign in again."},401);
    const user=await verify.json();
    if(!user?.id||!user?.email)return json({error:"Account missing email"},400);
    const body=new URLSearchParams({
      mode:"subscription",
      "line_items[0][price]":priceId,
      "line_items[0][quantity]":"1",
      "client_reference_id":user.id,
      "subscription_data[metadata][supabase_user_id]":user.id,
      "metadata[supabase_user_id]":user.id,
      customer_email:user.email,
      success_url:returnPage+"?checkout=success",
      cancel_url:returnPage+"?checkout=cancel"
    });
    const checkout=await fetch("https://api.stripe.com/v1/checkout/sessions",{
      method:"POST",headers:{authorization:"Bearer "+stripeKey,"content-type":"application/x-www-form-urlencoded"},body
    });
    const result=await checkout.json();
    if(!checkout.ok||!result?.url){
      console.error("Stripe checkout failed",checkout.status,result?.type||result?.error?.type);
      return json({error:"Could not start checkout. Verify the test Stripe price and secret."},502);
    }
    return json({url:result.url});
  }catch(err){console.error("Checkout failure",err instanceof Error?err.message:"unknown");return json({error:"Checkout temporarily unavailable"},500)}
});
