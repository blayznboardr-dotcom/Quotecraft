(()=>{'use strict';
if(document.querySelector('leadclinch-support'))return;
const script=document.currentScript;
const base=new URL('../',script.src);
const url=p=>new URL(p,base).href;
const topics=[
{id:'price',label:'Pricing & plans',match:/\b(pric(e|ing)|cost|subscription|subscribe|plan|pay|paid|checkout|stripe|trial|79|charge|billing|credit card)\b/i,answer:'The local demo is free, with no account or payment needed. A free test account lets you sign in; an active sandbox subscription unlocks cloud inquiry management. The planned cloud price is $79/month USD, but real-money subscriptions are not open yet. Test checkout does not charge real money; never enter real card details.',links:[['See pricing','pricing.html'],['Choose cloud plan (test)','leadkeeper/auth.html?mode=register&intent=subscribe']]},
{id:'register',label:'Create an account',match:/\b(register|registration|sign.?up|create (?:an? |my )?account|test account|early access|join)\b/i,answer:'You can create a free test account with your email and a password of at least 12 characters. Registration itself does not start a subscription. You can choose a sandbox subscription at registration or later from your account. The cloud preview is for fictional projects only.',links:[['Register free test account','leadkeeper/auth.html?mode=register'],['Sign in','leadkeeper/auth.html']]},
{id:'password',label:'Sign-in & password help',match:/\b(password|reset|sign.?in|log.?in|logged|confirmation|verif(?:y|ication)|lock(?:ed|out))\b/i,answer:'Open Sign in and use the email registered for your test account. For password recovery, enter your email and choose Send password reset email. Check your inbox and spam folder for confirmation or reset messages. New passwords must have at least 12 characters. If the email does not arrive or the error persists, contact support with the non-sensitive error message.',links:[['Open sign-in','leadkeeper/auth.html'],['Troubleshooting guide','help.html']]},
{id:'demo',label:'Try the free demo',match:/\b(demo|sample|fictional|free|try|without (?:an? )?account)\b/i,answer:'Open the free local demo and choose Load sample projects or enter a fictional inquiry. You can try the pipeline, statuses and follow-up dates without signing up. Demo records are stored in this browser, not transferred automatically to a cloud account. Download a backup before clearing local data or loading replacement samples.',links:[['Open free demo','leadkeeper/app.html'],['Getting started','help.html']]},
{id:'reminders',label:'Follow-ups & reminders',match:/\b(reminder|reminders|follow.?up|overdue|notification|notifications|scheduled|schedule|automatic emails)\b/i,answer:'The workspace shows overdue, due today, upcoming and unscheduled follow-ups. You can save daily email reminder preferences and a time zone, but automatic reminder delivery is disabled in the current preview. LeadClinch does not automatically contact your customers. Change follow-up dates in the inquiry details after you contact them.',links:[['Follow-up guide','help.html']]},
{id:'backup',label:'Backups & export',match:/\b(backup|back up|restore|export|download|recover|lost data|missing data|transfer|import)\b/i,answer:'The local demo offers Download backup and Restore backup (JSON). Restoring replaces the local list. Signed-in cloud preview accounts can download inquiry and activity history as JSON, including after test access expires. Cloud restoration is not available. Keep backup files private; contact support if an export fails.',links:[['Backup instructions','help.html']]},
{id:'workflow',label:'Using the workspace',match:/\b(leadclinch|features|lead|leads|inquiry|inquiries|pipeline|status|project|activity|notes|dashboard|add|edit|search|workflow|estimate|invoice|accounting|customer)\b/i,answer:'LeadClinch helps independent remodeling contractors track inquiries, estimated job values, sales stages, notes and follow-up dates. In the cloud preview, open Add a new inquiry, fill in fictional details and save. Use the status selector or customer details to update a record, and record calls, texts, emails or meetings in activity history. It does not create formal estimates or invoices.',links:[['Step-by-step help','help.html'],['Explore features','features.html']]},
{id:'devices',label:'Devices & team access',match:/\b(phone|mobile|tablet|device|android|iphone|team|staff|share|employee|app)\b/i,answer:'LeadClinch runs in a web browser rather than a separate mobile app. Some demo tables may scroll horizontally on smaller screens. Cloud workspaces are account-based; shared team access and user roles are not included. Please do not share account passwords.',links:[['Frequently asked questions','faq.html']]},
{id:'security',label:'Privacy & account security',match:/\b(privacy|security|secure|data breach|hacked|personal data|delete my account|compromised|refund|cancel|dispute|real charge)\b/i,answer:'For account-specific security, privacy, cancellation, refund or payment concerns, contact LeadClinch support. Do not share passwords, payment details, private customer records or security codes here. Paid subscriptions are not open yet, and the preview only uses fictional data.',links:[['Privacy notice','privacy.html'],['Billing & cancellation','billing.html']],escalate:true}
];
function answerFor(q){
if(/^\s*(hi|hey|hello|good (morning|evening|afternoon))[\s!?.]*$/i.test(q))return {answer:'Hi! Ask me about the demo, account setup, test subscriptions, follow-ups or backups.',links:[]};
if(/\b(thanks|thank you)\b/i.test(q)&&q.length<35)return {answer:'You’re welcome! Let me know if you need anything else.',links:[]};
if(/\b(human|representative|agent|contact|support ticket|talk to|email support|not working|error|failed|broken|bug|problem|issue|help me|doesn.t work)\b/i.test(q)&&!/\b(reset|password|pricing|backup|export|registration|sign.?in|log.?in)\b/i.test(q))return {answer:'I can help with common questions, but I can’t inspect your account or diagnose a specific error. Use Email support to describe what happened, the page and any non-sensitive error message.',links:[['Help Center','help.html']],escalate:true};
const priority=['security','password','backup','reminders','register','price','demo','devices','workflow'];
for(const id of priority){const topic=topics.find(t=>t.id===id);if(topic.match.test(q))return topic;}
return {answer:'I don’t have a confirmed answer for that. You can ask another question or send a message to LeadClinch support for individual help.',links:[['Browse help guides','help.html']],escalate:true};
}
const host=document.createElement('leadclinch-support');
document.body.append(host);
const root=host.attachShadow({mode:'open'});
const css=document.createElement('link');css.rel='stylesheet';css.href=url('assets/leadclinch-support.css?v=2');root.append(css);
const node=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt)e.textContent=txt;return e;};
const launcher=node('button','launcher','Support chat');launcher.type='button';launcher.setAttribute('aria-expanded','false');launcher.setAttribute('aria-controls','lc-chat-panel');root.append(launcher);
const panel=node('section','panel');panel.id='lc-chat-panel';panel.hidden=true;panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','lc-chat-heading');root.append(panel);
const header=node('div','chat-header');const headText=node('div');const title=node('h2','','LeadClinch support');title.id='lc-chat-heading';headText.append(title,node('p','','Automated help • Available anytime'));const close=node('button','close','Close');close.type='button';header.append(headText,close);panel.append(header);
const log=node('div','chat-log');log.setAttribute('role','log');log.setAttribute('aria-live','polite');log.setAttribute('aria-label','Conversation');log.setAttribute('tabindex','0');panel.append(log);
const recent=[];
let lastEntry='', aiPrevious='', busy=false, revision=0;
function msg(who,txt,links=[]){const bubble=node('div','message '+(who==='You'?'user':'assistant'));bubble.append(node('div','speaker',who),node('p','',txt));if(links.length){const actions=node('div','answer-links');for(const [label,path] of links){const a=node('a','',label);a.href=url(path);actions.append(a);}bubble.append(actions);}log.append(bubble);log.scrollTop=log.scrollHeight;}
msg('LeadClinch','Hi! I can answer common product, account and preview questions. For personal troubleshooting, email our support team.');
const chips=node('div','topics');chips.setAttribute('aria-label','Suggested questions');
for(const t of topics.slice(0,6)){const b=node('button','topic',t.label);b.type='button';b.addEventListener('click',()=>ask(t.label,t));chips.append(b);}panel.append(chips);
const form=node('form','composer');const label=node('label','sr','Ask a support question');label.htmlFor='lc-question';const input=node('input');input.id='lc-question';input.type='text';input.maxLength=500;input.placeholder='Type your question…';input.required=true;input.autocomplete='off';const send=node('button','send','Send');send.type='submit';form.append(label,input,send);panel.append(form);
const opt=node('label','ai-opt');const consent=node('input');consent.type='checkbox';opt.append(consent,document.createTextNode('Use AI answers (optional)'));panel.append(opt);const privacy=node('p','privacy','Do not enter passwords, card details or private customer information. AI answers send your question to Groq and can make mistakes.');const policy=node('a','',' Privacy');policy.href=url('privacy.html');privacy.append(policy);panel.append(privacy);consent.addEventListener('change',()=>{aiPrevious='';});
const handoff=node('div','handoff');const email=node('button','email','Email support');email.type='button';const clear=node('button','clear','Clear chat');clear.type='button';handoff.append(email,clear);panel.append(handoff);
const privatePattern=/(?:\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b(?:\d[ -]?){10,19}\b|\b(?:sk|gsk|pk|whsec)_[A-Za-z0-9_-]{10,}\b|\b(?:password|passcode|api key|token|security code)\s*[:=]\s*\S+)/i;
async function ask(q,topic){
q=q.trim();if(!q||busy)return;lastEntry=q;recent.push(q);if(recent.length>8)recent.shift();msg('You',q);input.value='';
const result=topic||answerFor(q);
if(privatePattern.test(q)){msg('LeadClinch','For your privacy, please do not send contact details, credentials or payment information in chat. Use Clear chat to remove it and ask again using only a general description.');return;}
if(topic||!consent.checked||result.id==='security'){msg('LeadClinch',result.answer,result.links||[]);if(consent.checked)aiPrevious=q;return;}
busy=true;const n=revision;send.disabled=true;send.textContent='Wait…';const prior=aiPrevious;aiPrevious=q;
try{
const res=await fetch('https://uwzacxekjukllifsnyxh.supabase.co/functions/v1/leadclinch-support-chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:q,previous:prior,consent:true}),signal:AbortSignal.timeout(15000)});
if(!res.ok)throw Error('unavailable');
const data=await res.json();
if(typeof data.answer!=='string'||!data.answer.trim())throw Error('unavailable');
if(n===revision)msg('LeadClinch AI',data.answer,result.links||[]);
}catch{if(n===revision){msg('LeadClinch','AI answers are temporarily unavailable. Here is the verified help information: '+result.answer,result.links||[]);}}
finally{if(n===revision){busy=false;send.disabled=false;send.textContent='Send';}}
}
form.addEventListener('submit',e=>{e.preventDefault();ask(input.value);input.focus();});
function open(){panel.hidden=false;launcher.setAttribute('aria-expanded','true');launcher.hidden=true;input.focus();log.scrollTop=log.scrollHeight;}
function hide(){panel.hidden=true;launcher.hidden=false;launcher.setAttribute('aria-expanded','false');launcher.focus();}
launcher.addEventListener('click',open);close.addEventListener('click',hide);
root.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();hide();}});
document.querySelectorAll('[data-lc-support-open]').forEach(b=>b.addEventListener('click',open));
clear.addEventListener('click',()=>{recent.length=0;lastEntry='';aiPrevious='';revision++;busy=false;send.disabled=false;send.textContent='Send';log.replaceChildren();msg('LeadClinch','Chat cleared. What can I help you with?');input.value='';input.focus();});
email.addEventListener('click',()=>{const q=lastEntry?'\n\nMy question or issue:\n'+lastEntry:'';const body='Hello LeadClinch Support,\n\nI need help with LeadClinch.'+q+'\n\nPage: '+location.pathname+'\n\nWhat I tried / non-sensitive error message:\n\nPlease reply to this email.\n';location.href='mailto:support@leadclinch.com?subject='+encodeURIComponent('LeadClinch support request')+'&body='+encodeURIComponent(body);msg('LeadClinch','Your email app should open with a draft. Review it, remove any private details, and send it to support@leadclinch.com. If no mail app opens, compose an email to that address in your preferred mail service.');});
})();