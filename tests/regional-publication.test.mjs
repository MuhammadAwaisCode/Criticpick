import test from 'node:test';
import assert from 'node:assert/strict';
import {regionalRows,escapeHtml} from '../src/lib/regional-catalogue.mjs';
import {classifyScan} from '../src/lib/document-antivirus.mjs';

const id='70000000-0000-0000-0000-000000000003';
const row={id,market:'GB',currency:'GBP',price:'9.95',name:'Tea',description:null,image_ids:[id],in_stock:true};
test('regional catalogue rejects mismatched market, currency, product, pagination or image records',()=>{
 assert.deepEqual(regionalRows([row],'GB',{product:id}),[row]);
 for(const diff of [{market:'US'},{currency:'PKR'},{price:'0.00'},{id:'invalid'},{name:''},{in_stock:'true'},{image_ids:[]}])assert.throws(()=>regionalRows([{...row,...diff}],'GB'));
 assert.throws(()=>regionalRows([row,row],'GB'));assert.throws(()=>regionalRows([row],'GB',{after:id}));
});
test('public catalogue renders user content as text',()=>{
 assert.equal(escapeHtml('<strong>A & "B"</strong>'),'&lt;strong&gt;A &amp; &quot;B&quot;&lt;/strong&gt;');
});
test('shared scan classification requires an explicit successful scan',()=>{
 const ok='Scanned files: 1\nInfected files: 0';
 assert.equal(classifyScan(0,ok),'clean');
 assert.equal(classifyScan(0,'Scanned files: 0\nInfected files: 0'),'error');
 assert.equal(classifyScan(1,ok),'infected');
 assert.equal(classifyScan(2,ok),'error');
 assert.equal(classifyScan(0,ok+'\nWARNING: signatures expired'),'error');
});
