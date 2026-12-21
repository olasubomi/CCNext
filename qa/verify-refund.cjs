const FRONTEND="https://staging.chopchow.app";
          const origin = 'https://chopchowserver2.onrender.com';
          async function send(path, init = {}) {
            return fetch(origin + path, { ...init, redirect: 'error', signal: AbortSignal.timeout(45_000) });
          }
          async function check(role) {
            const email = process.env[role.toUpperCase() + '_EMAIL'];
            const password = process.env[role.toUpperCase() + '_PASSWORD'];
            if (!email || !password) return 'Missing secrets';
            const signIn = await send('/api/user/signin', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email, password }),
            });
            if (signIn.status === 401) return 'Invalid credentials';
            if (!signIn.ok) return 'Sign-in HTTP ' + signIn.status;
            const { data } = await signIn.json();
            if (data?.isVerified === false) return 'Unverified account';
            if (data?.isVerified !== true || typeof data.token !== 'string' ||
              typeof data.user?._id !== 'string' || !/^[a-f0-9]{24}$/i.test(data.user._id)) return 'Unexpected sign-in response';
            const headers = { Authorization: 'Bearer ' + data.token, Accept: 'application/json' };
            const store = '67379db2f44b473816807273';
            return {headers, store, id:data.user._id};
          }
const item="659b10b933b4e794f5fe5a57",inventory="6b288d8c93f3ea0bb4e78b56";
const name="Fried Beans", shop="Chop Chow Market US";
async function api(user,path,body,method=body?"POST":"GET",extra={}) {
  const r=await send("/api/"+path,{method,headers:{...user.headers,"Content-Type":"application/json",...extra},
    body:body?JSON.stringify(body):undefined});
  requireCheck(r.ok,"Staging HTTP "+r.status);
  return r.json();
}

const order="6b28abb09e025eb38ed08ff6", group="6b28ab9f9e025eb38ed08fd1";
const requireCheck=(value,reason)=>{if(!value)throw Error(reason)};
async function main(){
  requireCheck(process.env.GITHUB_RUN_ATTEMPT==="1" && process.env.GITHUB_REF==="refs/heads/qa/ccd484-check-existing","Unexpected runner");
  const admin=await check("admin"), customer=await check("customer"),owner=await check("supplier");
  requireCheck(admin.id && customer.id && owner.id && new Set([admin.id,customer.id,owner.id]).size===3,"QA access");
  const queue=async()=> (await api(admin,"order/pickup-refunds")).orders;
  const receipt=()=>api(customer,"order/checkout/"+group);
  const before=await receipt();
  requireCheck(before.id===group && before.total_cents===700 && before.currency==="USD" && before.orders.length===1 &&
    before.orders[0].id===order && before.orders[0].store===owner.store && before.suppliers[0].line_items[0].item===item,"Allocation mismatch");
  if(before.orders[0].status==="REFUND_PENDING"){
    const pending=await queue();
    requireCheck(pending.length===1&&pending[0].id===order&&pending[0].approved===true&&pending[0].total_cents===700,"No prior approval");
    console.log("::notice::Existing approval verified. Looking up original Stripe refund.");
    const result=await api(admin,"order/pickup-refunds/"+order+"/approve",{});
    requireCheck(result.status==="REFUNDED","Provider pending");
  }
  const final=await receipt(), list=await api(owner,"order/supplier-orders");
  requireCheck(final.status==="REFUNDED" && final.orders[0].status==="REFUNDED" && final.orders[0].refund_cents===700,"Receipt");
  requireCheck(list.orders.find(o=>o.id===order)?.status==="REFUNDED" && (await queue()).length===0,"History");
  console.log("::notice::USD 7 refund confirmed in customer receipt and supplier history. Admin queue empty.");
  const browser=await require("playwright").chromium.launch({channel:"chrome"});
  try{
    const page=await browser.newPage();
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      return [origin,FRONTEND].includes(u.origin)&&["GET","OPTIONS"].includes(r.request().method())?r.continue():r.abort();
    });
    await page.addInitScript(({token,id})=>{
      if(location.origin!=="https://staging.chopchow.app")return;
      localStorage.setItem("x-auth-token",token);
      localStorage.setItem("in",String(Date.now()));
      localStorage.setItem("user",JSON.stringify({_id:id,isVerified:true,user_type:["customer"]}));
    },{token:customer.headers.Authorization.slice(7),id:customer.id});
    await page.goto(FRONTEND+"/checkout?purchase="+group,{waitUntil:"domcontentloaded"});
    await page.getByText("Refund confirmed · $7.00").waitFor();
    await page.getByText("Payment refunded",{exact:true}).waitFor();
    console.log("::notice::Signed-in Chrome receipt displays Payment refunded and USD 7 confirmed.");
  }finally{await browser.close()}
}
main().catch(e=>{console.log("::error::"+(/^Staging HTTP|^Receipt|^History|^Provider pending|^No prior/.test(e.message)?e.message:"Verification incomplete"));process.exitCode=1});
