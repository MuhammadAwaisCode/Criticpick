import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compileFunction} from 'node:vm';
import {PostgrestClient} from '@supabase/postgrest-js';
import {vendorSection,changePassword} from '../src/services/vendor/account-settings.js';
import {storeSnapshot} from '../src/services/vendor/catalogue.js';
import {normalizeProductImage} from '../src/lib/product-image-processing.js';
import sharp from 'sharp';

const action = await readFile(new URL('../src/actions/notificationActions.js',import.meta.url),'utf8');
function notifications(transport) {
  const db=new PostgrestClient('https://fixture.invalid/rest/v1',{fetch:transport});
  db.auth={getUser:async()=>({data:{user:{id:'owner'}}})};
  return compileFunction(action.replace(/^import .+;\r?$/gm,'').replaceAll('export async function','async function')+
    '\nreturn fetchNotifications;', ['createClient','diagnose'])(()=>db,()=>{});
}
test('Installed PostgREST client handles successful empty history with and without count header',async()=>{
  for(const header of [true,false]) {
    const fetchRows=notifications(async(url,init)=>{
      assert.equal(new URL(url).searchParams.get('user_id'),'eq.owner');
      if(init.method==='HEAD') return new Response(null,{headers:header?{'content-range':'*/0'}:{}});
      return Response.json([]);
    });
    const result=await fetchRows();
    assert.deepEqual(result,{success:true,data:[],next:null,unreadCount:0,hasMore:false});
  }
});
test('Optional notification projection denial retries only owner-visible core columns',async()=>{
  const fetchRows=notifications(async(url,init)=>{
    const args=new URL(url).searchParams;
    assert.equal(args.get('user_id'),'eq.owner');
    if(init.method==='HEAD') return new Response(null,{headers:{'content-range':'*/1'}});
    if(args.get('select').includes('type')) return Response.json({code:'42703'},{status:400});
    return Response.json([{id:1,is_read:false,created_at:null,title:'Notice',message:''}]);
  });
  assert.equal((await fetchRows()).data[0].time,'');
});
test('Notification keyset handles null dates, equal timestamps and rejects malformed cursors',async()=>{
  for(const cursor of [{id:1,created_at:null},{id:1,created_at:'2025-01-01T00:00:00.123456+00:00'}]) {
    const fetchRows=notifications(async(url,init)=>{
      if(init.method==='HEAD') return new Response(null,{headers:{'content-range':'*/0'}});
      const args=new URL(url).searchParams;
      if(cursor.created_at===null){assert.equal(args.get('created_at'),'is.null');assert.equal(args.get('id'),'lt.1');}
      else {assert.ok(args.get('or').includes(cursor.created_at));assert.ok(args.get('or').includes('created_at.is.null'));}
      return Response.json([]);
    });
    assert.equal((await fetchRows(undefined,cursor)).success,true);
  }
  assert.equal((await notifications(()=>assert.fail())(undefined,{id:'invalid',created_at:null})).success,false);
});
test('Store data accepts a single persisted row and nullable optional text, rejects missing records',()=>{
  const row={revision:1,display_name:'Shop',tagline:null,description:null,support_email:null,support_phone:null};
  assert.equal(storeSnapshot([row]).description,'');
  for(const invalid of [null,[],[row,row],{revision:1}]) assert.throws(()=>storeSnapshot(invalid));
});
test('Account settings reject mass assignment, markup, unsafe social URLs and weaker policies',()=>{
  const profile={contactName:'Contact',phone:'+15555555555',city:'',country:''};
  for(const key of ['vendor_id','email','verification_status','roles']) assert.throws(()=>vendorSection('profile',{...profile,[key]:'bad'}));
  const seo={metaTitle:'Title',metaDescription:'',metaKeywords:'',facebookUrl:'',instagramUrl:'',twitterUrl:'',youtubeUrl:'',tiktokUrl:''};
  for(const url of ['javascript:alert(1)','https://facebook.com.example/','https://user@facebook.com/']) assert.throws(()=>vendorSection('seo',{...seo,facebookUrl:url}));
  assert.throws(()=>vendorSection('seo',{...seo,metaTitle:'<script>'}));
  assert.throws(()=>vendorSection('policies',{acceptReturns:false,returnWindowDays:0}));
});
test('Password update requires matching input, verified session, required MFA and provider-confirmed actor',async()=>{
  const current='old fixture value', next='new fixture value';
  const db=(level,user,error)=>({auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:level,nextLevel:'aal2'}})},
    updateUser:async params=>{assert.deepEqual(params,{current_password:current,password:next});return {data:{user},error};}}});
  for(const [session,actor,confirmation] of [[null,null,next],[null,'a','wrong'],[db('aal1'),'a',next],
    [db('aal2',null,{}),'a',next],[db('aal2',{id:'b'}),'a',next]]) {
    assert.equal((await changePassword(session,actor,current,next,confirmation)).success,false);
  }
  assert.equal((await changePassword(db('aal2',{id:'a'}),'a',current,next,next)).success,true);
});
test('Avatar decoder rejects forged content and produces normalized WebP without EXIF',async()=>{
  await assert.rejects(normalizeProductImage(Buffer.from('<svg/>'),'image/png'));
  const png=await sharp({create:{width:4,height:4,channels:3,background:'white'}}).png().toBuffer();
  const output=await normalizeProductImage(png,'image/png');
  const metadata=await sharp(output).metadata();
  assert.equal(metadata.format,'webp');assert.equal(metadata.exif,undefined);
});
