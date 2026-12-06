import { isActiveCustomer } from '../../lib/permissions-core.js';
import { isPublicUuid } from '../../lib/public-catalogue-data.js';
import { checkoutEnabled } from '../customer/checkout.js';

const DAY=86400000, PAGE=50;
const buckets=['available','pending','held','used','expired','reversed'];
const money=n=>Number.isSafeInteger(n)&&n>=0;
const timestamp=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return null;
 const n=Date.parse(v);return Number.isFinite(n)&&new Date(n).toISOString()===v?n:null;
};
const sum=values=>values.reduce((a,b)=>a+BigInt(b),0n);
const invalid=()=>({success:false,error:'Wallet records could not be verified.'});

// A read-only projection of recorded lots, never a spend authorization.
export function walletStatement(data,customerId,after,policy,now){
 if(!isPublicUuid(customerId)||(after!==null&&!isPublicUuid(after))||!Number.isSafeInteger(now)||policy?.unlockDay!==8||policy?.expiryCalendarDays!==45)return null;
 const asOf=timestamp(data?.as_of);
 if(data?.customer_id!==customerId||data.currency!=='PKR'||data.complete_summary!==true||asOf===null||asOf>now||now-asOf>120000||!Array.isArray(data.lots)||data.lots.length>PAGE+1||!buckets.every(k=>money(data.totals?.[k])))return null;
 const totals=Object.fromEntries(buckets.map(k=>[k,data.totals[k]]));
 if(sum(Object.values(totals))>BigInt(Number.MAX_SAFE_INTEGER))return null;
 const nextExpiry=data.next_expiry_at===null?null:timestamp(data.next_expiry_at);
 if(totals.available===0?data.next_expiry_at!==null:nextExpiry===null||nextExpiry<=now)return null;
 const pageTotals=Object.fromEntries(buckets.map(k=>[k,0n]));
 let previous=after, pageExpiry=null;
 const rows=[];
 for(const r of data.lots){
  if(!r||r.customer_id!==customerId||r.currency!=='PKR'||!isPublicUuid(r.id)||!isPublicUuid(r.order_id)||(previous!==null&&r.id<=previous))return null;
  const amounts=[r.earned_minor,r.remaining_minor,r.used_minor,r.expired_minor,r.reversed_minor];
  if(!amounts.every(money)||r.earned_minor===0||sum(amounts.slice(1))!==BigInt(r.earned_minor))return null;
  const created=timestamp(r.created_at),delivered=timestamp(r.delivered_at),activated=timestamp(r.activated_at),expires=timestamp(r.expires_at);
  if(created===null||created>asOf||(r.delivered_at!==null&&(delivered===null||delivered<created||delivered>asOf)))return null;
  if(r.activated_at===null){
   if(r.expires_at!==null||r.used_minor!==0||r.expired_minor!==0)return null;
  }else if(activated===null||delivered===null||activated<=delivered+(policy.unlockDay-1)*DAY||activated>asOf||expires!==activated+policy.expiryCalendarDays*DAY)return null;
  if(r.expired_minor>0&&(expires===null||expires>asOf))return null;
  const remaining=r.remaining_minor;
  switch(r.status){
   case 'pending':if(!remaining||activated!==null||r.reversed_minor!==0)return null;pageTotals.pending+=BigInt(remaining);break;
   case 'active':if(!remaining||activated===null||expires<=now)return null;pageTotals.available+=BigInt(remaining);pageExpiry=pageExpiry===null?expires:Math.min(pageExpiry,expires);break;
   case 'held':if(!remaining)return null;pageTotals.held+=BigInt(remaining);break;
   case 'used':if(remaining!==0||!r.used_minor||r.expired_minor||r.reversed_minor)return null;break;
   case 'expired':if(remaining!==0||!r.expired_minor||r.reversed_minor)return null;break;
   case 'reversed':if(remaining!==0||!r.reversed_minor)return null;break;
   default:return null;
  }
  pageTotals.used+=BigInt(r.used_minor);pageTotals.expired+=BigInt(r.expired_minor);pageTotals.reversed+=BigInt(r.reversed_minor);
  previous=r.id;
  rows.push({id:r.id,orderId:r.order_id,status:r.status,createdAt:r.created_at,expiresAt:r.expires_at,earned:r.earned_minor,remaining,used:r.used_minor,expired:r.expired_minor,reversed:r.reversed_minor});
 }
 const full=after===null&&rows.length<=PAGE;
 if(buckets.some(k=>pageTotals[k]>BigInt(totals[k])||(full&&pageTotals[k]!==BigInt(totals[k]))))return null;
 if(pageExpiry!==null&&(nextExpiry===null||nextExpiry>pageExpiry))return null;
 if(full&&nextExpiry!==pageExpiry)return null;
 return {currency:'PKR',asOf:data.as_of,totals,nextExpiryAt:data.next_expiry_at,rows:rows.slice(0,PAGE),next:rows.length>PAGE?rows[PAGE-1].id:null};
}

export async function readWalletStatement(db,account,after,env,policy,clock=Date.now){
 if(env?.CUSTOMER_WALLET_STAGING_ENABLED!=='true'||!checkoutEnabled(env))return {success:false,error:'Wallet integration is not enabled.'};
 if(!isActiveCustomer(account)||!isPublicUuid(account.id))return {success:false,error:'Customer access could not be verified.'};
 if(after!==null&&!isPublicUuid(after))return invalid();
 try{
  const {data,error}=await db.rpc('cp_customer_wallet_statement_v1',{p_after:after});
  const statement=!error&&walletStatement(data,account.id,after,policy,clock());
  return statement?{success:true,statement}:invalid();
 }catch{return invalid();}
}
