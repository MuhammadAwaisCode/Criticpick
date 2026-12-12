import {publicCatalogueClient} from '@/lib/public-catalogue-client';
import {storefrontMarket} from '@/lib/storefront-market.mjs';
import {escapeHtml,publicId,regionalRows} from '@/lib/regional-catalogue.mjs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8','Vary':'Host',
 'Content-Security-Policy':"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
 'X-Content-Type-Options':'nosniff'};
const style='*{box-sizing:border-box}body{font:16px/1.5 system-ui,sans-serif;margin:0;color:#192330;background:#faf9f6}main,header{max-width:76rem;margin:auto;padding:1.5rem}header{border-bottom:1px solid #d9dad6}a{color:inherit}header a,h2 a{text-decoration:none}header a{font-size:1.4rem;font-weight:700}.grid{display:grid;gap:1.5rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))}article{background:white;border:1px solid #dededb;border-radius:12px;padding:1rem}img{width:100%;height:16rem;object-fit:contain}h2{font-size:1.1rem}p{overflow-wrap:anywhere}nav{margin:2rem 0}';
export async function GET(request){
 const market=storefrontMarket(request.headers.get('host'),process.env.STOREFRONT_MARKET_DOMAINS);
 if(!market||market==='PK')return new Response(null,{status:404,headers});
 const params=new URL(request.url).searchParams, after=params.get('after'), product=params.get('product'),store=params.get('store');
 if((store!==null&&(store.length>100||!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(store)))||(after!==null&&!publicId(after))||(product!==null&&!publicId(product))||(after&&product))return new Response(null,{status:400,headers});
 try{
  const {data,error}=await publicCatalogueClient().rpc('cp_regional_catalogue_v1',{p_market:market,p_after:after,p_product:product,p_store:store});
  if(error)throw Error();
  const records=regionalRows(data,market,{after,product});
  if((product||store&&!after)&&!records.length)return new Response('Product unavailable.',{status:404,headers});
  const region=new Intl.DisplayNames(['en'],{type:'region'}).of(market);
  const cards=records.slice(0,24).map(row=>{
   const seller=typeof row.store_slug==='string'&&row.store_slug.length<=100&&/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.store_slug)&&typeof row.store_name==='string'?'<p><a href="/store/'+row.store_slug+'">'+escapeHtml(row.store_name)+'</a></p>':'';
   const price=new Intl.NumberFormat('en',{style:'currency',currency:row.currency,currencyDisplay:'code'}).format(Number(row.price));
   return '<article><a href="/?product='+row.id+'"><img alt="" src="/api/catalogue/product-image?productId='+row.id+'&amp;imageId='+row.image_ids[0]+'"></a><h2><a href="/?product='+row.id+'">'+escapeHtml(row.name)+'</a></h2>'+seller+'<p>'+price+' · '+(row.in_stock?'In stock':'Out of stock')+'</p>'+(product?'<p>'+escapeHtml(row.description||'')+'</p>':'')+'</article>';
  }).join('');
  const base=store?'/store/'+store:'/';
  const next=records.length===25?'<nav><a href="'+base+'?after='+records[23].id+'">Next page</a></nav>':'';
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+escapeHtml(product?records[0].name:region+' catalogue')+' | Critipick</title><style>'+style+'</style><header><a href="/">Critipick</a></header><main><h1>'+escapeHtml(store?(records[0]?.store_name||store):region+' catalogue')+'</h1><div class="grid">'+(cards||'<p>No published products on this page.</p>')+'</div>'+next+'</main></html>',{headers});
 }catch{return new Response('The regional catalogue is temporarily unavailable.',{status:503,headers});}
}
