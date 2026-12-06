import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { randomBytes, createHash } from 'node:crypto';
import policy from '../src/lib/mlmLogic.js';

test('documented direct sale rates require an identified CEO rank', () => {
  for (const [rank, cod, prepaid] of [
    ['STARTER', 6, 8], ['SILVER', 6, 8], ['GOLD', 10, 12], ['DIAMOND', 15, 17]
  ]) assert.deepEqual(policy.directSaleRates(rank), { cod, prepaid });
  for (const rank of [null, 'BASIC', 'BRONZE', 'unknown']) assert.equal(policy.directSaleRates(rank), null);
});

test('only an absent referral window uses the original default', () => {
  assert.equal(policy.referralAttributionDays(undefined), 365);
  assert.equal(policy.referralAttributionDays('90'), 90);
  for (const invalid of ['', '0', '-1', '1.5', '30days', '9007199254740992']) {
    assert.equal(policy.referralAttributionDays(invalid), null);
  }
});

// Run the actual actions with local adapters. No Next.js runtime or network.
const source = await readFile(new URL('../src/actions/affiliateActions.js', import.meta.url), 'utf8');
function actions(client, catalogue = {}) {
  const body = source.replace(/^import .*;$/gm, '').replace(/^export async function/gm, 'async function');
  return Function('createClient', 'getApprovedAffiliate', 'fetchPublicProduct', 'referralAttributionDays', 'process',
    body + '\nreturn {fetchAffiliateDashboardData, fetchAnalyticsData, createAffiliateLink, fetchAffiliateLinks, fetchDirectReferrals, fetchReferralTree, fetchCommissionsLog, fetchPayoutHistory, requestPayout};')(
    async () => client, async () => ({ id: 'owner' }), async () => catalogue, policy.referralAttributionDays, { env: { NEXT_PUBLIC_SITE_URL: 'https://store.example' } });
}

test('analytics rejects foreign ownership and avoids reporting a truncated click total', async () => {
  const db = { from(table) {
    assert.equal(table, 'affiliate_links');
    return { select() { return { eq(field, id) {
      assert.equal(field, 'affiliate_id'); assert.equal(id, 'owner');
      return { data: [{ affiliate_id: 'owner', clicks: 3 }], count: 2 };
    } }; } };
  } };
  const api = actions(db);
  assert.equal(await api.fetchAnalyticsData('foreign'), null);
  assert.deepEqual(await api.fetchAnalyticsData('owner'), { totalClicks: null, linksCount: 2 });
  assert.equal(await api.fetchAffiliateDashboardData('foreign'), null);
});

test('unpublished product cannot reach affiliate link insertion', async () => {
  const result = await actions({}, { success: true, product: null })
    .createAffiliateLink('owner', '11111111-1111-1111-1111-111111111111');
  assert.deepEqual(result, { success: false, error: 'Product unavailable for promotion' });
});


const productId = '11111111-1111-1111-1111-111111111111';
const savedUrl = `https://store.example/products/${productId}?ref=owner`;

test('creation uses narrow session RPC and verifies canonical saved link', async () => {
  for (const tamper of [{}, { affiliate_id: 'foreign' }, { url: 'https://other.example/' }, { product_id: 'foreign' }, { slug: 'other' }]) {
    const db = { rpc(name, args) {
      assert.equal(name, 'cp_create_affiliate_product_link');
      assert.deepEqual(Object.keys(args).sort(), ['p_product_id', 'p_request_id', 'p_sub_id']);
      assert.equal(args.p_product_id, productId);
      const slug = `prod_${productId}_${args.p_request_id}`;
      return { data: { id: args.p_request_id, affiliate_id: 'owner', product_id: productId,
        sub_id: args.p_sub_id, slug, url: `/go/${slug}`, ...tamper } };
    } };
    const result = await actions(db, { success: true, product: { id: productId } }).createAffiliateLink('owner', productId);
    assert.equal(result.success, Object.keys(tamper).length === 0);
    if (result.success) assert.equal(result.url, `https://store.example/go/${result.link.slug}`);
  }
});

test('catalogue response must identify the requested product before insertion', async () => {
  const result = await actions({}, { success: true, product: { id: 'other' } }).createAffiliateLink('owner', productId);
  assert.equal(result.success, false);
});

test('saved link reads suppress external, mismatched and injected destinations without deleting records', async () => {
  const urls = [savedUrl, 'https://other.example/', savedUrl + '&ref=other', savedUrl.replace('ref=owner','ref=foreign'), savedUrl + '#other'];
  const db = { from() { return { select() { return { eq(field, id) {
    assert.equal(field, 'affiliate_id'); assert.equal(id, 'owner');
    return { order() { return { data: urls.map((url,i) => ({ id: String(i), affiliate_id: 'owner', product_id: productId, sub_id: '', url })) }; } };
  } }; } }; } };
  const links = await actions(db).fetchAffiliateLinks('owner');
  assert.equal(links.length, urls.length);
  assert.deepEqual(links.map(row => row.url), [savedUrl, '', '', '', '']);
  await assert.rejects(actions(db).fetchAffiliateLinks('foreign'), /Unauthorized/);
});

test('foreign rows in saved-link response fail closed', async () => {
  const db = { from() { return { select() { return { eq() { return { order() { return { data: [{ affiliate_id: 'foreign' }] }; } }; } }; } }; } };
  await assert.rejects(actions(db).fetchAffiliateLinks('owner'), /Unable to load/);
});

const requestId = '22222222-2222-2222-2222-222222222222';
const slug = `prod_${productId}_${requestId}`;

test('saved canonical short links and valid legacy rows use same-store resolver', async () => {
  const db = { from() { return { select() { return { eq() { return { order() {
    return { data: [savedUrl, `/go/${slug}`, '/go/foreign', 'https://other.example/go/'+slug].map(url => ({
      id: requestId, affiliate_id: 'owner', product_id: productId, sub_id: '', slug, url
    })) };
  } }; } }; } }; } };
  const rows = await actions(db).fetchAffiliateLinks('owner');
  assert.deepEqual(rows.map(row => row.url), [`https://store.example/go/${slug}`, `https://store.example/go/${slug}`, '', '']);
});

const routeSource = await readFile(new URL('../src/app/go/[slug]/route.js', import.meta.url), 'utf8');
function route(rpc, options = {}) {
  class Response {
    constructor(_body, init) {
      Object.assign(this, init);
      this.savedCookies = [];
      this.cookies = { set: (...args) => this.savedCookies.push(args) };
    }
  }
  return Function('NextResponse', 'publicCatalogueClient', 'createSessionClient', 'createBackendClient',
    'randomBytes', 'createHash', 'process',
    routeSource.replace(/^import .*;$/gm, '').replace(/^export /gm, '') + '\nreturn GET;')(
    Response, () => ({ rpc }), () => ({auth: {getUser: options.getUser || (async () => ({data: {user: null}, error: {name:'AuthSessionMissingError'}}))}}),
    options.backend || (() => assert.fail('unexpected tracking backend')), randomBytes, createHash,
    {env: options.env || {}});
}

test('public resolver accepts only matching product UUID and does not write', async () => {
  for (const result of [{ data: productId }, { data: 'https://evil.example' }, { data: requestId }, { data: null }, { data: productId, error: {} }]) {
    const get = route((name, args) => {
      assert.equal(name, 'cp_resolve_affiliate_product');
      assert.deepEqual(args, { p_slug: slug });
      return result;
    });
    const response = await get(null, { params: { slug } });
    assert.equal(response.status, 302);
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(response.headers.Location, result.data === productId && !result.error ? `/products/${productId}` : '/products');
  }
});

test('malformed and injected slugs never call resolver; backend failure falls back safely', async () => {
  for (const invalid of [null, '', '../evil', slug + '\n', slug + '?x=1', slug.replace('prod_', 'PROD_')]) {
    const response = await route(() => assert.fail('unexpected RPC'))(null, { params: { slug: invalid } });
    assert.equal(response.headers.Location, '/products');
  }
  const response = await route(() => { throw new Error('backend unavailable'); })(null, { params: { slug } });
  assert.equal(response.headers.Location, '/products');
});

const stageRef = 'abcdefghijklmnopqrst';
const stageEnv = { AFFILIATE_TRACKING_STAGING_ENABLED:'true', AFFILIATE_TRACKING_STAGING_REF:stageRef,
  NEXT_PUBLIC_SUPABASE_URL:`https://${stageRef}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY:'mock-only' };
function navigation(cookie, method = 'GET', extra = {}) {
  const headers = new Map(Object.entries({'sec-fetch-mode':'navigate','sec-fetch-dest':'document','sec-fetch-user':'?1', ...extra}));
  return {method, headers, cookies: {get: () => cookie ? {value:cookie} : undefined}};
}
const hash = token => createHash('sha256').update(token,'ascii').digest('hex');
const expiration = () => new Date(Date.now()+86400*1000).toISOString();
const receipt = (token='new', overrides={}) => {
  const expires_at=expiration();
  return {product_id:productId,slug,token,expires_at,link_created_at:new Date(Date.parse(expires_at)-365*86400*1000).toISOString(),...overrides};
};

test('tracking is off by default and rejects production or mismatched staging configuration', async () => {
  for (const env of [{}, {...stageEnv, AFFILIATE_TRACKING_STAGING_ENABLED:'false'},
    {...stageEnv, AFFILIATE_TRACKING_STAGING_REF:'tyalwttsquvgccpxqkeo',NEXT_PUBLIC_SUPABASE_URL:'https://tyalwttsquvgccpxqkeo.supabase.co'},
    {...stageEnv, AFFILIATE_TRACKING_STAGING_REF:'wrong'}, {...stageEnv,AFFILIATE_ATTRIBUTION_DAYS:'366'}, {...stageEnv,AFFILIATE_ATTRIBUTION_DAYS:'90'}]) {
    let calls=0;
    const result=await route(()=>({data:productId}),{env,backend:()=>{calls++;throw Error('unexpected');}})(navigation(),{params:{slug}});
    assert.equal(calls,0); assert.equal(result.savedCookies.length,0); assert.equal(result.headers.Location,`/products/${productId}`);
  }
});

test('valid guest navigation records only token hashes and stores secure cookie after confirmed result', async () => {
  let args;
  const result=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc(name,input){
    assert.equal(name,'cp_record_affiliate_visit_v2'); args=input;
    return {data:receipt()};
  }})})(navigation(),{params:{slug}});
  assert.equal(result.savedCookies.length,1);
  const [name,value,opts]=result.savedCookies[0];
  assert.equal(name,'__Host-cp-referral'); assert.match(value,/^[a-f0-9]{64}$/);
  assert.deepEqual(args,{p_slug:slug,p_product_id:productId,p_previous_hash:null,p_new_hash:hash(value),p_actor:null});
  assert.equal(opts.httpOnly,true);assert.equal(opts.secure,true);assert.equal(opts.sameSite,'lax');assert.equal(opts.path,'/');
  assert.ok(opts.maxAge>0 && opts.maxAge<=86400);
});

test('repeat visit uses original token and database expiry without extending it', async () => {
  const prior='a'.repeat(64); let args;
  const result=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc(_name,input){args=input;
    return {data:receipt('previous')};
  }})})(navigation(prior),{params:{slug}});
  assert.equal(args.p_previous_hash,hash(prior));assert.equal(result.savedCookies[0][1],prior);
});

test('prefetch, HEAD and non-navigation requests do not record tracking', async () => {
  for (const request of [navigation(null,'HEAD'),navigation(null,'GET',{'sec-purpose':'prefetch'}),
    navigation(null,'GET',{'sec-fetch-user':null}),navigation(null,'GET',{'sec-fetch-mode':'cors'})]) {
    let calls=0;
    const result=await route(()=>({data:productId}),{env:stageEnv,backend:()=>{calls++;throw Error('unexpected');}})(request,{params:{slug}});
    assert.equal(calls,0);assert.equal(result.savedCookies.length,0);
  }
});

test('tracking rejection, invalid expiry, auth error and identity mismatch never issue a cookie', async () => {
  for (const data of [null,receipt('new',{product_id:requestId}),
    receipt('previous'),
    receipt('new',{expires_at:'invalid'}),
    receipt('new',{expires_at:new Date(Date.now()-1000).toISOString()})]) {
    const result=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc:()=>({data})})})(navigation(),{params:{slug}});
    assert.equal(result.savedCookies.length,0); assert.equal(result.headers.Location,`/products/${productId}`);
  }
  let calls=0;
  const result=await route(()=>({data:productId}),{env:stageEnv,getUser:async()=>({error:{name:'AuthApiError'}}),backend:()=>{calls++;}})(navigation(),{params:{slug}});
  assert.equal(calls,0);assert.equal(result.savedCookies.length,0);
});

test('authenticated visitor identity is derived from verified session, not request parameters', async () => {
  let actor;
  const result=await route(()=>({data:productId}),{env:stageEnv,getUser:async()=>({data:{user:{id:requestId}}}),
    backend:()=>({rpc:(_name,args)=>{actor=args.p_actor;return {data:null};}})})(navigation(),{params:{slug,actor:'foreign'}});
  assert.equal(actor,requestId);assert.equal(result.savedCookies.length,0);
});


test('CEO policy rejects a renewed window, a future creation date and a mismatched link receipt', async () => {
  const now=Date.now();
  for (const data of [receipt('new',{link_created_at:new Date(now).toISOString()}),
    receipt('new',{link_created_at:new Date(now+86400000).toISOString(),expires_at:new Date(now+366*86400000).toISOString()}),
    receipt('new',{slug:slug.replace(requestId,productId)}),receipt('new',{link_created_at:null})]) {
    const response=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc:()=>({data})})})(navigation(),{params:{slug}});
    assert.equal(response.savedCookies.length,0);
  }
});

test('a confirmed different referral replaces the previous browser token without extending link expiry', async () => {
  const prior='b'.repeat(64); let args;
  const data=receipt();
  const response=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc(_name,input){args=input;return {data};}})})(navigation(prior),{params:{slug}});
  assert.equal(args.p_previous_hash,hash(prior));
  assert.notEqual(response.savedCookies[0][1],prior);
  assert.equal(args.p_new_hash,hash(response.savedCookies[0][1]));
  assert.ok(response.savedCookies[0][2].maxAge<=86400);
});

test('a referral expired exactly at the current time cannot set a cookie', async () => {
  const now=Date.now();
  const data=receipt('new',{expires_at:new Date(now).toISOString(),link_created_at:new Date(now-365*86400000).toISOString()});
  const response=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc:()=>({data})})})(navigation(),{params:{slug}});
  assert.equal(response.savedCookies.length,0);
});


test('A to B to A navigation uses matching link receipts and replaces browser token each switch', async () => {
  const otherSlug=`prod_${productId}_${productId}`;
  let cookie=null; const seen=[];
  for (const link of [slug,otherSlug,slug]) {
    const data=receipt('new',{slug:link});
    const old=cookie;
    const response=await route(()=>({data:productId}),{env:stageEnv,backend:()=>({rpc(name,args){
      assert.equal(name,'cp_record_affiliate_visit_v2');
      assert.equal(args.p_slug,link);
      assert.equal(args.p_previous_hash,old?hash(old):null);
      seen.push(args.p_slug);
      return {data};
    }})})(navigation(cookie),{params:{slug:link}});
    assert.equal(response.savedCookies.length,1);
    cookie=response.savedCookies[0][1];
    assert.notEqual(cookie,old);
  }
  assert.deepEqual(seen,[slug,otherSlug,slug]);
});

// B02I: exercise the actual dashboard actions using session-scoped read adapters.
function historyClient(table, rows, expectedLimit = 100) {
  return { from(name) {
    assert.equal(name, table);
    const query = {
      select(fields) { assert.ok(fields.includes('affiliate_id')); assert.ok(!fields.includes('*')); return query; },
      eq(field, id) { assert.equal(field, 'affiliate_id'); assert.equal(id, 'owner'); return query; },
      order() { return query; },
      limit(n) { assert.equal(n, expectedLimit); return { data: rows }; }
    };
    return query;
  } };
}

test('dashboard history reads only owned bounded records and strips extraneous financial fields', async () => {
  for (const [table, method] of [['commissions','fetchCommissionsLog'], ['payouts','fetchPayoutHistory']]) {
    const row = { id:'record', affiliate_id:'owner', order_id:'order', method:'bank', amount:'10.00', status:'Paid', created_at:'2026-01-01', details:{ secret:'hidden' } };
    const api = actions(historyClient(table,[row]));
    const [result] = await api[method]('owner');
    assert.equal(result.status,'Paid');
    assert.equal(result.amount,'10.00');
    assert.equal(result.affiliate_id,undefined);
    assert.equal(result.details,undefined);
    await assert.rejects(api[method]('foreign'));
    for (const rows of [[{...row,affiliate_id:'foreign'}], [row,row], [null], Array.from({length:101},(_,i)=>({...row,id:String(i)}))]) {
      await assert.rejects(actions(historyClient(table,rows))[method]('owner'), /Unable to load financial records/);
    }
  }
});

test('direct partner query uses real schema, rejects foreign or cyclic rows and preserves read errors', async () => {
  const row = {id:'partner',parent_id:'owner',full_name:'Partner',rank:'Silver',created_at:'2026-01-01',email:'private'};
  function client(data,error) { return {from(table) {
    assert.equal(table,'affiliates');
    return {select(fields) { assert.equal(fields,'id, full_name, rank, created_at, parent_id'); return {eq(field,id) {assert.equal(field,'parent_id');assert.equal(id,'owner');return {order(){return {data,error};}};}}; }};
  }}; }
  const api=actions(client([row]));
  assert.deepEqual(await api.fetchDirectReferrals('owner'),[{id:'partner',full_name:'Partner',rank:'Silver',created_at:'2026-01-01'}]);
  await assert.rejects(api.fetchDirectReferrals('foreign'),/Unauthorized/);
  for (const rows of [[{...row,parent_id:'foreign'}],[{...row,id:'owner'}],[row,row]]) await assert.rejects(actions(client(rows)).fetchDirectReferrals(),/Unable to load/);
  await assert.rejects(actions(client(null,{message:'schema error'})).fetchDirectReferrals(),/Unable to load/);
});

test('canonical link expiry is fixed from creation; legacy or invalid dates are unverified', async () => {
  const now=Date.now();
  const row={id:requestId, affiliate_id:'owner',product_id:productId,sub_id:'',slug,url:`/go/${slug}`};
  const dates=[new Date(now-366*86400000).toISOString(),new Date(now-86400000).toISOString(),new Date(now+86400000).toISOString(),null];
  const db={from(){return {select(){return {eq(){return {order(){return {data:[...dates.map((created_at,i)=>({...row,id:String(i),created_at})),{...row,id:'legacy',slug:null,url:savedUrl,created_at:dates[1]}]};}};}};}};}};
  const result=await actions(db).fetchAffiliateLinks('owner');
  assert.deepEqual(result.map(r=>r.windowStatus),['expired','within_window','unverified','unverified','unverified']);
  assert.equal(Date.parse(result[1].expiresAt)-Date.parse(dates[1]),365*86400000);
  assert.equal(result[4].expiresAt,null);
});

test('analytics rejects rows outside the approved affiliate even when count matches', async () => {
  const db={from(){return {select(){return {eq(){return {data:[{affiliate_id:'foreign',clicks:5}],count:1};}};}};}};
  assert.equal(await actions(db).fetchAnalyticsData('owner'),null);
});

test('dashboard reads recorded rank and history without inferring financial or monthly eligibility', async () => {
  const db={from(table){
    if(table==='commissions') return historyClient(table,[{id:'c',affiliate_id:'owner',status:'Cleared',amount:'50.00'}],5).from(table);
    if(table==='affiliate_links') return {select(){return {eq(){return {data:[],count:0};}};}};
    assert.equal(table,'affiliates');
    return {select(fields,options){return {eq(field,id){assert.equal(id,'owner');return options?.head ? {count:2} : {single(){return {data:{id:'owner',rank:'Gold'}};}};}};}};
  }};
  const result=await actions(db).fetchAffiliateDashboardData('owner');
  assert.equal(result.profile.rank,'Gold');
  assert.equal(result.directReferralsCount,2);
  assert.equal(result.commissions[0].status,'Cleared');
  for(const field of ['activeDirectCount','availableBalance','totalEarnings','masterReferralLink']) assert.equal(result[field],undefined);
});

test('payout requests remain disabled without any database write', async () => {
  const result=await actions({}).requestPayout('owner',1000,'bank',{});
  assert.equal(result.success,false);
  assert.match(result.error,/unavailable/);
});
