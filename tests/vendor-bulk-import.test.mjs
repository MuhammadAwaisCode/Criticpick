import {strict as assert} from 'node:assert';
import {templateCsv,parseCsv,prepareRows,importRow,stableUuid} from '../src/lib/vendor-bulk-import.mjs';
const id='10000000-0000-4000-8000-000000000001';
const cat=[{id,slug:'hair-care'}],files=[{name:'a.webp',type:'image/webp',size:100}];
const csv=templateCsv+'Sample,SKU-1,sample,hair-care,"Description, with ""quotes""",3500,,1,kg,50,5,a.webp,\n';
assert.equal(parseCsv(csv)[0].description,'Description, with "quotes"');
const [row]=prepareRows(csv,cat,files);
assert.equal(row.stock,50);assert.equal(row.core.categoryId,id);

const legacyCsv=csv
  .replace(',youtube_url\n','\n')
  .replace(',a.webp,\n',',a.webp\n');

const [legacyRow]=prepareRows(legacyCsv,cat,files);

assert.deepEqual(legacyRow.core,row.core);

assert.equal(
  await stableUuid('criticpick-bulk-core-v1:'+JSON.stringify(legacyRow.core)),
  await stableUuid('criticpick-bulk-core-v1:'+JSON.stringify(row.core))
);

const videoCsv=csv.replace(
  'a.webp,\n',
  'a.webp,https://youtu.be/a6SK46P-b3c\n'
);

const [videoRow]=prepareRows(videoCsv,cat,files);

assert.equal(
  videoRow.core.youtubeUrl,
  'https://www.youtube.com/watch?v=a6SK46P-b3c'
);

assert.throws(
  ()=>prepareRows(
    videoCsv.replace('https://youtu.be/','https://invalid.example/'),
    cat,files
  ),
  /YouTube/
);

const [zeroRow]=prepareRows(csv.replace(',50,5,',',0,0,'),cat,files);
assert.equal(zeroRow.stock,0);
assert.equal(zeroRow.threshold,0);

for(const invalid of ['-1','1.5','','2147483648']){
  assert.throws(
    ()=>prepareRows(csv.replace(',50,5,',','+invalid+',5,'),cat,files),
    /Stock/
  );
  assert.throws(
    ()=>prepareRows(csv.replace(',50,5,',',50,'+invalid+','),cat,files),
    /Stock/
  );
}
assert.throws(()=>prepareRows(csv.replace('hair-care','missing'),cat,files),/Category/);
assert.throws(()=>prepareRows(csv,cat,[]),/Missing/);
assert.throws(()=>prepareRows(csv.replace(',3500,',',0,'),cat,files),/price/);
assert.throws(()=>prepareRows(csv+csv.split('\n')[1]+'\n',cat,files),/Duplicate/);
assert.throws(()=>parseCsv(templateCsv+'bad'),/columns/);
assert.equal(await stableUuid('same'),await stableUuid('same'));
assert.notEqual(await stableUuid('same'),await stableUuid('other'));
let inventory={inventory_exists:false};let requests=[],images=[],stockWrites=0;
const api={
 save:async input=>{requests.push(input.requestId);return {success:true,productId:id,revision:1};},
 image:async (productId,imageId)=>{assert.equal(productId,id);images.push(imageId);return {success:true,imageId,isMain:true};},
 inventory:async()=>({success:true,inventory}),
 stock:async(productId,expected,stock,threshold)=>{stockWrites++;inventory={inventory_exists:true,stock,low_stock_threshold:threshold,reserved_quantity:0};return {success:true,inventory};}
};
assert.equal((await importRow(row,api)).state,'ready');
assert.equal((await importRow(row,api)).state,'ready');
assert.equal(requests[0],requests[1]);assert.equal(images[0],images[1]);assert.equal(stockWrites,1);
inventory={...inventory,stock:49};assert.equal((await importRow(row,api)).state,'review');assert.equal(stockWrites,1);
let calls=0;assert.equal((await importRow(row,{...api,image:async()=>({success:false}),inventory:async()=>{calls++;}})).state,'review');assert.equal(calls,0);
inventory={inventory_exists:false};
const beforeZeroStockWrites=stockWrites;

assert.equal((await importRow(zeroRow,api)).state,'ready');
assert.equal(inventory.stock,0);
assert.equal(inventory.low_stock_threshold,0);
assert.equal((await importRow(zeroRow,api)).state,'ready');
assert.equal(stockWrites,beforeZeroStockWrites+1);

console.log('PASS: CSV validation, duplicate prevention, stable retry IDs, image failure handling, stock preservation');
