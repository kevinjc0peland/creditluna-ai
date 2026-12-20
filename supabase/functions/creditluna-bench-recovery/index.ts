const ORIGIN = 'https://bench.creditluna.com';
const headers = {'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Headers': 'content-type, apikey', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store', 'Vary': 'Origin'};
const reply = (body: unknown, status=200) => Response.json(body,{status,headers});
async function rpc(name: string, body: unknown) {
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 const r=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/creditluna_bench_reset_'+name,{method:'POST',headers:{apikey:key!,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 if(!r.ok) throw new Error('database');
 return await r.json();
}
Deno.serve(async req => {
 if(req.headers.get('origin')!==ORIGIN) return reply({ok:false,error:'This request is not available here.'},403);
 if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
 if(req.method!=='POST') return reply({ok:false,error:'Please use the recovery form.'},405);
 if(!req.headers.get('content-type')?.startsWith('application/json')) return reply({ok:false,error:'Please use the recovery form.'},415);
 try {
 const raw=await req.text();
 if(raw.length>2048) return reply({ok:false,error:'Please check your details.'},413);
 const b=JSON.parse(raw);
 if(typeof b.handle!=='string'||!/^@(kevin|professor|nyx|frenchie|og\.fo|aria)$/.test(b.handle)) return reply({ok:false,error:'Please choose one of the invited seats.'},400);
 if(b.action==='finish') {
 if(typeof b.code!=='string'||!/^\d{8}$/.test(b.code)||typeof b.secret!=='string'||b.secret.length<12||new TextEncoder().encode(b.secret).length>72) return reply({ok:false,error:'Enter your eight digit code and a secret with at least 12 characters and no more than 72 bytes.'},400);
 const d=await rpc('finish',{p_handle:b.handle,p_code:b.code,p_secret:b.secret});
 return reply(d);
 }
 if(b.action!=='request') return reply({ok:false,error:'Please choose a recovery step.'},400);
 const key=Deno.env.get('CREDITLUNA_RESEND_API_KEY');
 if(!key) return reply({ok:false,error:'Recovery email is not ready yet. Please try again later.'},503);
 const n=new Uint32Array(1);do{crypto.getRandomValues(n)}while(n[0]>=4200000000);
 const code=String(n[0]%100000000).padStart(8,'0');
 const d=await rpc('request',{p_handle:b.handle,p_code:code});
 if(!d.ok) return reply(d);
 const email=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':crypto.randomUUID()},body:JSON.stringify({from:Deno.env.get('CREDITLUNA_RECOVERY_FROM')||'CreditLuna <onboarding@resend.dev>',to:[d.email],subject:'Your CreditLuna Bench reset code',text:'CreditLuna The Bench\n\nYour reset code is '+code+'\n\nThis code expires in 10 minutes and can be used once. Return to the Bench to choose your new sign-in secret. If you did not request this, ignore this email. Your current secret still works.',html:'<!doctype html><html><body style="margin:0;background:#F7F4EE;font-family:Inter,Arial,sans-serif;color:#17223B"><main style="max-width:480px;margin:32px auto;background:white;border-radius:28px;padding:36px"><div style="font-size:32px;color:#5D9C97">☾</div><p style="font-weight:800">CreditLuna · The Bench</p><h1 style="font-size:26px">A fresh start for your seat.</h1><p>Your private reset code</p><p style="background:#E9E0FC;border-radius:16px;padding:20px;font-size:30px;font-weight:800;letter-spacing:5px">'+code+'</p><p>This code expires in 10 minutes and can be used once.</p><p>Return to the Bench to choose your new sign-in secret.</p><p style="color:#596174;font-size:13px">If you did not request this, ignore this email. Your current secret still works.</p></main></body></html>'})});
 if(!email.ok){const error=await email.json().catch(()=>({}));return reply({ok:false,error:error.name==='validation_error'?'The email provider is waiting for sender verification. Please ask Kevin to finish the email setup.':'Your code could not be sent. Please wait a minute and try again.'},502)}
 const sent=await email.json();
 if(!sent.id) return reply({ok:false,error:'Your code could not be confirmed. Please try again later.'},502);
 return reply({ok:true,message:'Your code is on its way to the recovery email for this seat. It expires in 10 minutes.'});
 } catch { return reply({ok:false,error:'Recovery is temporarily unavailable. Please try again later.'},500); }
});
