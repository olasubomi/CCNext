import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:'chrome'});
const url='https://staging.chopchow.app';
try {
  for(const width of [390,900,1440,3200]) {
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(10000);
    const user={_id:'a'.repeat(24),username:'Demo',first_name:'Demo',user_type:['customer','supplier','driver','admin']};
    await page.addInitScript(user=>{
      localStorage.setItem('user',JSON.stringify(user));
      localStorage.setItem('x-auth-token','demo');
      localStorage.setItem('persist:root',JSON.stringify({Auth:JSON.stringify({authUser:user,isAuthenticated:true})}));
    },user);
    await page.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin!==url && u.origin!=='https://chopchowserver2.onrender.com') return r.abort();
      if(!u.pathname.startsWith('/api/')) return u.origin===url && r.request().method()==='GET'?r.continue():r.abort();
      if(r.request().method()==='OPTIONS') return r.fulfill({status:204,headers:{'access-control-allow-origin':url,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET, POST, OPTIONS'}});
      const path=u.pathname;
      const json=path.endsWith('/groceries/list')?{data:{data:[{groceryItems:[{}]}]}}:
        path.endsWith('/managed-stores')?{stores:[]}:
        path.endsWith('/supplier-orders')?{assigned:false,orders:[]}:
        path.includes('/moderation/')?{data:{count:4}}:{data:[]};
      return r.fulfill({json,headers:{'access-control-allow-origin':url}});
    });
    await page.goto(url);
    await page.locator('.home-slides .hero').first().waitFor();
    await page.waitForTimeout(700);
    for(const sel of ['.home-slides','.home-section-one','.section_4_box','.section-six_box','.section_cities']){
      const box=await page.locator(sel).boundingBox();
      assert(Math.abs(box.width-width)<2,sel+' at '+width+' actual '+box.width);
    }
    console.log('::notice::Homepage sections passed '+width);
    await page.goto(url+'/dashboard/manage-store');
    const search=await page.getByRole('searchbox').boundingBox();
    const links=await page.getByRole('navigation',{name:'Store operations'}).boundingBox();
    assert(search.y>=links.y+links.height+8,'Search row at '+width);
    console.log('::notice::Store spacing passed '+width);
    await page.goto(url+'/dashboard');
    for(const [name,summary] of [['Customer','1 grocery list'],['Supplier','No order fulfillment assigned'],['Driver','Vehicle model missing'],['Admin','4 stores in the review list']]){
      await page.locator('main').getByRole('button',{name,exact:true}).click();
      await page.locator('main').getByText(summary,{exact:true}).waitFor();
      assert(await page.locator('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Overflow '+name+' at '+width);
    }
    console.log('::notice::All role views passed '+width);
    await page.close();
  }
} finally {await browser.close()}
