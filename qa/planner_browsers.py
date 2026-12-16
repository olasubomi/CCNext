from playwright.sync_api import sync_playwright

from urllib.parse import urlparse
store='a'*24
def route(r):
 u=urlparse(r.request.url)
 if u.netloc=="staging.chopchow.app" and r.request.method=="GET":return r.continue_()
 if u.netloc!="chopchowserver2.onrender.com":return r.abort()
 hdr={"access-control-allow-origin":"https://staging.chopchow.app","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"authorization,content-type"}
 if r.request.method=="OPTIONS":return r.fulfill(status=204,headers=hdr)
 if not u.path.startswith('/api/'):return r.abort()
 if u.path.endswith('/shipping-plan'):
  if r.request.method=='GET':return r.fulfill(headers=hdr,json=dict(offers=[dict(id='sample',price=1499,discount=0,name='Demo')],leads=[dict(id='sample',name='Sample vendor')],revision=0,editable=False))
  plan=r.request.post_data_json["plan"]
  assert plan["inventory"]=="sample" and plan["samplePrice"]==1499
  shipping=0 if plan["threshold"]==1499 else plan["fee"]
  return r.fulfill(headers=hdr,json=dict(merchandise=1499,shipping=shipping,shippingTax=18 if shipping else 0,days=6,contribution=676+shipping,margin=4510 if not shipping else 5549))
 if u.path.endswith('/manage/'+store):return r.fulfill(headers=hdr,json=dict(data=dict(supplier=dict(_id=store,store_name='Demo',supplier_address={}),access=dict(canEditProfile=True,canManageStaff=True,shippingOverview=dict(store=store,state='UNSET',leadStorage=True)))))
 return r.fulfill(headers=hdr,json={})
with sync_playwright() as p:
 b=p.chromium.launch(channel="chrome", args=["--no-sandbox"])
 page=b.new_page()
 page.route("**/*",route)
 page.add_init_script('localStorage.setItem("x-auth-token","demo")')
 page.on('pageerror',lambda e:print(str(e)[:140]))
 page.set_default_timeout(15000)
 for w in [390,1440]:
  page.set_viewport_size(dict(width=w,height=844))
  page.goto('https://staging.chopchow.app/dashboard/management?storeId='+store,timeout=90000)
  page.get_by_text('Product mapping & shipping calculator').click()
  button=page.get_by_text('Calculate margin',exact=True)
  button.click()
  page.get_by_text('Estimated contribution $6.76 · 45.1%').wait_for()
  print(w, page.locator('details').first.evaluate('(e)=>[e.clientWidth,e.scrollWidth]'))
  assert page.locator("details").first.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
  page.get_by_label('Customer shipping ($)').fill('3.50')
  page.get_by_label('Shipping tax (%)').fill('5.25')
  button.click()
  page.get_by_text('Shipping tax $0.18',exact=False).wait_for()
  page.get_by_label('Free shipping from',exact=False).fill('14.99')
  button.click()
  page.get_by_text('Estimated contribution $6.76 · 45.1%').wait_for()
  assert page.get_by_text('Save private draft').count()==0
  print('passed',w)
 b.close()
