import test from "node:test";
import assert from "node:assert/strict";
import { csvRows, review, exportLeads, fileRows } from "../src/util/supplierLeads.mjs";

test("historical prices and approval flags are never imported", () => {
  const {accepted} = review(csvRows('Title\nSeller as recorded,Product,Platform,Old price,Status\n"Co, Ltd",Rice,Direct,2,Approved'), []);
  assert.deepEqual(accepted, [{supplier:"Co, Ltd",product:"Rice",platform:"Direct",url:"",email:""}]);
  assert.match(exportLeads(accepted), /Unverified/);
  assert.deepEqual(review(csvRows(exportLeads(accepted)), []).accepted, accepted);
});
test("preview skips missing products, malformed contact details and duplicates", () => {
  const rows = csvRows("Supplier,Product,URL,Email\nA,Rice\na, rice \nA,\nA,Soap,http://example.org\nA,Cups,,oops\nA,Milk");
  const result = review(rows, []);
  assert.equal(result.accepted.length, 2);
  assert.deepEqual(result.issues.map(i=>i.row),[3,4,5,6]);
  assert.equal(review(rows,result.accepted).accepted.length,0);
});
test("malformed headers and oversized files fail before import", async () => {
  assert.throws(()=>csvRows("Product,Name\nA,B"));
  assert.throws(()=>csvRows("Supplier,Product,Vendor\nA,B,C"));
  assert.throws(()=>csvRows("Supplier,Product\n"+ "A,B\n".repeat(501)));
  await assert.rejects(fileRows({size:4*1024*1024}),/3 MB/);
});
test("export neutralizes formulas", () => {
  assert.match(exportLeads(review(csvRows("Supplier,Product\n=1+1,Test"),[]).accepted), /'=1\+1/);
});
