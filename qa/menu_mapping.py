from playwright.sync_api import sync_playwright

from urllib.parse import urlparse
store='a'*24
assigned=False
saved={}
images=set()
def route(r):
 u=urlparse(r.request.url)
 if u.netloc=="res.cloudinary.com":
  assert "w_80,h_80" in u.path
  images.add(u.path)
  return r.fulfill(content_type="image/svg+xml",body='<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="32" fill="orange"/></svg>')
 if u.netloc=="staging.chopchow.app" and r.request.method=="GET":return r.continue_()
 if u.netloc!="chopchowserver2.onrender.com":return r.abort()
 hdr={"access-control-allow-origin":"https://staging.chopchow.app","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","access-control-allow-headers":"authorization,content-type"}
 if r.request.method=="OPTIONS":return r.fulfill(status=204,headers=hdr)
 if not u.path.startswith('/api/'):return r.abort()
 if u.path.endswith("/supplier-leads"):
  assert r.request.method=="GET"
  return r.fulfill(headers=hdr,json=dict(revision=1,leads=[dict(supplier="Kitchen",product="Pot",platform="",email="",url="")]))
 if u.path.endswith("/inventory-v2/managed-stores"):
  return r.fulfill(headers=hdr,json=dict(stores=[dict(id=store,name="Demo")] if assigned else []))
 if u.path.endswith("/inventory-v2/catalog"):
  assert assigned
  if not u.query:
   return r.fulfill(headers=hdr,json=dict(items=[dict(id="salt",name="salt",type="Product",image="https://res.cloudinary.com/demo/image/upload/salt.jpg")]+[dict(id=str(i),name="Zucchini "+str(i),type="Product",image="https://res.cloudinary.com/demo/image/upload/"+str(i)+".jpg") for i in range(50)],next="second"))
  assert u.query=="after=second"
  return r.fulfill(headers=hdr,json=dict(items=[dict(id="Public",name="Rice",type="Product"),
   dict(id="pepper",name="Red Bell Pepper",type="Product"),dict(id="Private",name="Excluded",type="Recipe")],next=None))
 if "/stores/"+store+"/inventory-v2" in u.path:
  assert assigned
  if r.request.method=="GET":return r.fulfill(headers=hdr,json=dict(offers=list(saved.values())))
  body=r.request.post_data_json
  if r.request.method=="POST":
   assert body["item"]=="Public" and body["availability"]=="UNAVAILABLE"
   saved["rice"]=dict(body,id="rice",store=store,item_name="Rice",item_type="Product",revision=0)
  else:
   assert body["revision"]==saved["rice"]["revision"] and u.path.endswith("/rice")
   if r.request.method=="DELETE":saved["rice"]["availability"]="UNAVAILABLE"
   else:
    assert r.request.method=="PATCH"
    saved["rice"].update(body)
   saved["rice"]["revision"]+=1
  return r.fulfill(headers=hdr,json=dict(offer=saved["rice"]))
 if '/inventory/user-inventory/' in u.path:
  def row(i,name,store_id=store):
   return dict(_id="legacy"+str(i),item=dict(_id="item"+str(i),item_name=name),storeId=[dict(_id=store_id)],item_type="Product")
  return r.fulfill(headers=hdr,json=dict(data=dict(inventoryItems=[row(i,"Other"+str(i)) for i in range(6)]+[row(8,"Bowl"),row(9,"Bowl"),row(10,"Foreign","b"*24)])))
 if u.path.endswith('/shipping-plan'):
  if r.request.method=='GET':return r.fulfill(headers=hdr,json=dict(offers=[dict(id='sample',price=1499,discount=0,name='Demo'),dict(id='offer8',itemId='item8',name='Bowl',price=1299,discount=100,type='Product'),dict(id='offer7',itemId='item7',name='Soup',price=500,discount=0,type='Meal')]+[dict(id=o['id'],itemId=o['item'],name=o['item_name'],price=o['price_cents'],discount=0,type=o['item_type']) for o in saved.values()],leads=[dict(id='sample',name='Sample vendor'),dict(id='lead1',name='Kitchen · Pot')],revision=0,editable=False))
  plan=r.request.post_data_json["plan"]
  assert plan["inventory"]=="sample" and plan["samplePrice"]==1499
  shipping=0 if plan["threshold"]==1499 else plan["fee"]
  return r.fulfill(headers=hdr,json=dict(merchandise=1499,shipping=shipping,shippingTax=18 if shipping else 0,days=6,contribution=676+shipping,margin=4510 if not shipping else 5549))
 if u.path.endswith('/manage/'+store):return r.fulfill(headers=hdr,json=dict(data=dict(supplier=dict(_id=store,store_name='Demo',supplier_address={}),access=dict(canEditProfile=True,canManageStaff=True,shippingOverview=dict(store=store,state='UNSET',leadStorage=True)))))
 return r.fulfill(headers=hdr,json={})
with sync_playwright() as p:
 b=p.chromium.launch(channel="chrome", args=["--no-sandbox"])
 page=b.new_page()
 page.context.route("**/*",route)
 page.add_init_script('localStorage.setItem("x-auth-token","demo");localStorage.setItem("user",JSON.stringify({_id:"fixture"}))')
 page.on('pageerror',lambda e:print(str(e)[:140]))
 page.set_default_timeout(15000)
 for w in [390,1440]:
  page.set_viewport_size(dict(width=w,height=844))
  page.goto('https://staging.chopchow.app/dashboard/management?storeId='+store,timeout=90000)
  page.get_by_role("button",name="Inventory",exact=True).click()
  search=page.get_by_label("Search meals and products")
  page.get_by_text("Soup",exact=True).wait_for()
  assert not page.get_by_text("Foreign").count()
  search.fill("bOw")
  page.get_by_role("button",name="Bowl · $11.99").click()
  assert page.get_by_role("row").count()==2
  page.get_by_role("button",name="Estimate shipping",exact=True).click()
  page.get_by_text("Bowl · $11.99",exact=True).wait_for()
  assert not page.get_by_label("Store inventory").count()
  assert page.get_by_label("Source SKU").input_value()==""
  assert page.locator("form").filter(has_text="Calculate margin").evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
  search.fill("")
  search.press("Enter")
  page.get_by_label("Filter category").select_option("Meal")
  assert not page.get_by_text("Bowl",exact=True).count()
  page.get_by_label("Filter category").select_option("")
  page.get_by_text("Try a sample shipping estimate").click()
  button=page.get_by_text('Calculate margin',exact=True)
  button.click()
  page.get_by_text('Estimated contribution $6.76 · 45.1%').wait_for()
  print(w, page.locator('section').filter(has_text='Calculate margin').last.evaluate('(e)=>[e.clientWidth,e.scrollWidth]'))
  assert page.locator('section').filter(has_text='Calculate margin').last.evaluate("(e)=>e.scrollWidth<=e.clientWidth+1")
  page.get_by_label('Customer shipping ($)').fill('3.50')
  page.get_by_label('Shipping tax (%)').fill('5.25')
  button.click()
  page.get_by_text('Shipping tax $0.18',exact=False).wait_for()
  page.get_by_label('Free shipping from',exact=False).fill('14.99')
  button.click()
  page.get_by_text('Estimated contribution $6.76 · 45.1%').wait_for()
  assert page.get_by_text('Save private draft').count()==0
  def click(name):page.get_by_role("button",name=name,exact=True).click()
  click("Supplier directory")
  page.get_by_text("Kitchen",exact=True).wait_for()
  page.get_by_label("Supplier",exact=True).fill("Draft")
  click("Inventory")
  page.get_by_text("You don’t have inventory access",exact=False).wait_for()
  assert not page.get_by_text("Add offer",exact=True).count()
  click("Supplier directory")
  assert page.get_by_label("Supplier",exact=True).input_value()=="Draft"
  assigned=True
  click("Inventory")
  images.clear()
  click("Add offer")
  page.get_by_label("Search the public catalog").click()
  page.get_by_role("option",name="salt · Product").wait_for()
  page.get_by_role("listbox").locator("img").first.wait_for()
  page.wait_for_function("()=>document.querySelector('[role=listbox] img')?.naturalWidth===80")
  print("Initial thumbnails",len(images))
  assert 0<len(images)<10
  page.get_by_label("Search the public catalog").press("Escape")
  click("Cancel")
  assert not page.get_by_role("button",name="Purchasing inventory").count()
  search.fill("Rice")
  click("Add offer")
  catalog=page.get_by_label("Search the public catalog")
  catalog.wait_for()
  assert catalog.input_value()=="Rice"
  assert page.get_by_role("button",name="Inventory",exact=True).locator("span").last.evaluate("e=>getComputedStyle(e).color")=="rgb(0, 0, 0)"
  page.get_by_role("option",name="Rice · Product").wait_for()
  catalog.fill("")
  assert page.get_by_role("listbox").get_by_role("option").count()==53
  page.get_by_label("Unit price").fill("1.23")
  catalog.fill("Missing & fresh")
  page.get_by_text("No public items match this name.",exact=True).wait_for()
  for kind,field in [("product","productName"),("meal","itemMealName"),("utensil","utensilName")]:
   with page.expect_popup() as opened:
    page.get_by_role("link",name="Suggest "+kind,exact=True).click()
   form=opened.value
   form.on("pageerror",lambda err:print(str(err)[:120]))
   form.wait_for_function("id=>document.getElementById(id)?.value==='Missing & fresh'",arg=field,timeout=30000)
   form.close()
  click("Refresh catalog")
  page.get_by_text("No public items match this name.",exact=True).wait_for()
  assert page.get_by_label("Unit price").input_value()=="1.23"
  catalog.fill("SALT")
  page.get_by_role("option",name="salt · Product").click()
  page.get_by_text("salt · Product",exact=True).wait_for()
  catalog.fill("red  bell peppers")
  page.get_by_role("option",name="Red Bell Pepper · Product").wait_for()
  catalog.press("Enter")
  page.get_by_text("Red Bell Pepper · Product",exact=True).wait_for()
  catalog.fill("Rice")
  page.get_by_role("option",name="Rice · Product").click()
  page.get_by_label("Unit price").fill("6.00")
  page.get_by_label("Units in stock").fill("2")
  click("Save offer")
  rice=page.get_by_role("row").filter(has=page.get_by_text("Rice",exact=True))
  rice.get_by_role("button",name="Estimate shipping").wait_for()
  rice.scroll_into_view_if_needed()
  assert rice.count()==1
  click("Edit offer")
  page.get_by_label("Units in stock").fill("5")
  click("Save offer")
  page.get_by_text("5 units",exact=True).wait_for()
  assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1")
  click("Refresh offers")
  page.get_by_text("5 units",exact=True).wait_for()
  rice.get_by_role("button",name="Estimate shipping").click()
  page.get_by_text("Rice · $6.00",exact=True).wait_for()
  page.get_by_label("Supplier lead").select_option("lead1")
  assert page.get_by_label("Supplier lead").input_value()=="lead1"
  assert page.get_by_text("5 units",exact=True).count()==1
  page.goto("https://staging.chopchow.app/dashboard/manage-store/inventory?storeId="+store)
  page.get_by_text("5 units",exact=True).wait_for()
  assert not page.get_by_text("Estimate shipping",exact=True).count()
  click("Edit offer")
  page.get_by_role("combobox",name="Availability").select_option("AVAILABLE")
  click("Save offer")
  click("Remove from sale")
  page.get_by_text("Offer removed from sale.",exact=True).wait_for()
  assert saved["rice"]["availability"]=="UNAVAILABLE"
  saved.clear()
  assigned=False
  print('passed',w)
 b.close()
