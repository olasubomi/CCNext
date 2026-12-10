const {chromium,devices}=require("playwright");
const fs=require("node:fs/promises");
(async()=>{
  await fs.mkdir("qa/results",{recursive:true});
  const browser=await chromium.launch();
  const results=[];
  try {
    for(const [environment,origin] of [["production","https://chopchow.app"],["staging","https://staging.chopchow.app"]]){
      for(const [device,options] of [["desktop",{viewport:{width:1440,height:900}}],["mobile",devices["iPhone 13"]]]){
        const context=await browser.newContext({...options,serviceWorkers:"block"});
        await context.route("**/*",route=>["GET","HEAD","OPTIONS"].includes(route.request().method())?route.continue():route.abort());
        for(const path of ["/","/login"]){
          const page=await context.newPage();
          const entry={environment,device,path,errors:[]};
          page.on("pageerror",()=>entry.errors.push("uncaught page error"));
          try {
            const response=await page.goto(origin+path,{waitUntil:"domcontentloaded",timeout:30000});
            entry.status=response?.status();
            await page.locator("body").waitFor({timeout:10000});
            entry.title=await page.title();
            entry.controls=await page.getByRole("button").allTextContents();
            await page.screenshot({path:"qa/results/"+environment+"-"+device+"-"+(path==="/"?"home":"login")+".png",fullPage:true,timeout:15000});
          }catch(error){entry.failure=error.name;}
          results.push(entry);
          await page.close();
        }
        await context.close();
      }
    }
  }finally{await browser.close();await fs.writeFile("qa/results/report.json",JSON.stringify(results,null,2));}
  if(results.some(x=>x.failure||!x.status||x.status>=400||x.errors.length))process.exitCode=1;
})().catch(error=>{console.error(error.name);process.exitCode=1;});
