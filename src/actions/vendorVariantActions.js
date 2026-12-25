'use server';

import {createClient} from '@/lib/supabase/server';
import {getAccount,getVendorStatus} from '@/lib/permissions.js';
import {isUuid} from '@/lib/vendor-catalogue-input';

const fail=error=>({success:false,error});

async function vendorClient(){
  const db=await createClient();
  const account=await getAccount(db);

  if(
    !account||
    await getVendorStatus(db,account)!=='active'
  ){
    throw Error('Approved vendor account required.');
  }

  return db;
}

function normalize(rows){
  if(!Array.isArray(rows)||rows.length>100){
    throw Error('Maximum 100 variants allowed.');
  }

  let total=0;
  const skus=new Set();
  const options=new Set();

  return rows.map(row=>{
    if(
      typeof row?.dimension!=='string'||
      typeof row?.palette!=='string'||
      typeof row?.sku!=='string'
    ){
      throw Error('Invalid variant fields.');
    }

    const dimension=row.dimension.trim();
    const palette=row.palette.trim();
    const sku=row.sku.trim();
    const stockText=String(row.stock??'');

    if(
      dimension.length>100||
      palette.length>100||
      (!dimension&&!palette)||
      !sku||
      sku.length>100||
      !/^[0-9]{1,10}$/.test(stockText)
    ){
      throw Error(
        'Each variant requires an option, SKU and whole stock quantity.'
      );
    }

    const stock=Number(stockText);
    total+=stock;

    if(stock>2147483647||total>2147483647){
      throw Error('Stock limit exceeded.');
    }

    const skuKey=sku.toLowerCase();
    const optionKey=JSON.stringify([
      dimension.toLowerCase(),
      palette.toLowerCase()
    ]);

    if(skus.has(skuKey)||options.has(optionKey)){
      throw Error('Duplicate variant SKU or options.');
    }

    skus.add(skuKey);
    options.add(optionKey);

    if (
      row.price != null &&
      typeof row.price !== 'string' &&
      typeof row.price !== 'number'
    ) {
      throw Error('Invalid variant price.');
    }

    const priceText = String(row.price ?? '').trim();

    if (
      priceText !== '' &&
      (
        !/^[0-9]{1,8}(?:\.[0-9]{1,2})?$/.test(priceText) ||
        Number(priceText) < 0.01 ||
        Number(priceText) > 99999999.99
      )
    ) {
      throw Error('Enter a valid variant price or leave it empty.');
    }

    const price = priceText === ''
      ? null
      : Number(priceText);

    return {dimension,palette,sku,stock,price};
  });
}

async function readVariants(db,productId){
  const {data,error}=await db.rpc(
    'cp_get_draft_variants',
    {p_product_id:productId}
  );

  if(
    error||
    data?.product_id!==productId||
    !Number.isSafeInteger(data.revision)||
    data.revision<0||
    !Array.isArray(data.variants)||
    data.variants.length>100||
    data.variants.some(row=>
      !isUuid(row?.id)||
      !Object.hasOwn(row,'price')||
      (row.price!==null&&typeof row.price!=='number')||
      !Number.isInteger(row.stock)||
      row.stock<0
    )||
    new Set(data.variants.map(row=>row.id)).size
      !==data.variants.length||
    (data.revision===0&&data.variants.length!==0)
  ){
    throw Error('Variant records could not be verified.');
  }

  normalize(data.variants);

  return {
    success:true,
    revision:data.revision,
    variants:data.variants.map(row=>({
      id:row.id,
      dimension:row.dimension,
      palette:row.palette,
      sku:row.sku,
      stock:String(row.stock),
      price:row.price===null?'':String(row.price)
    }))
  };
}

export async function getDraftVariants(productId){
  try{
    if(!isUuid(productId)){
      return fail('Invalid product.');
    }

    return await readVariants(
      await vendorClient(),productId
    );

  }catch{
    return fail('Could not load saved variants.');
  }
}

export async function saveDraftVariants(
  productId,revision,rows
){
  let variants;

  try{
    if(
      !isUuid(productId)||
      !Number.isSafeInteger(revision)||
      revision<0
    ){
      throw Error('Invalid variant revision.');
    }

    variants=normalize(rows);

  }catch(error){
    return fail(error.message);
  }

  try{
    const db=await vendorClient();

    const {data,error}=await db.rpc(
      'cp_save_draft_variants',
      {
        p_product_id:productId,
        p_expected_revision:revision,
        p_variants:variants
      }
    );

    if(error){
      return fail(
        error.code==='40001'
          ?'Variants changed. Reload saved variants.'
          :error.code==='23505'
            ?'Variant SKU or options already exist.'
            :'Variant save not confirmed. Check SKU and saved records.'
      );
    }

    if(
      data?.product_id!==productId||
      data.revision!==revision+1||
      data.variant_count!==variants.length||
      data.draft_stock_total!==variants.reduce(
        (sum,row)=>sum+row.stock,0
      )
    ){
      return fail(
        'Save response not verified. Reload saved variants.'
      );
    }

    const saved=await readVariants(db,productId);

    if(
      saved.revision!==data.revision||
      JSON.stringify(normalize(saved.variants))
        !==JSON.stringify(variants)
    ){
      return fail(
        'Saved matrix changed. Reload before editing.'
      );
    }

    return saved;

  }catch{
    return fail(
      'Variant save not confirmed. Reload saved variants.'
    );
  }
}
