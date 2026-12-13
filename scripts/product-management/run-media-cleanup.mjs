import {
  getProductMediaWriter
} from '../../src/lib/product-media-writer.mjs';

import {
  getCleanupBatch,
  cleanupImage,
  reconcileUploads
} from './media-cleanup.mjs';

try{
  const args=process.argv.slice(2);

  if(
    args.length!==0&&
    !(args.length===2&&args[0]==='--delete')&&
    !(args.length===1&&args[0]==='--reconcile')
  ){
    throw Error('Invalid cleanup arguments.');
  }

  const db=await getProductMediaWriter();

  if(args.length===0){
    const paths=await getCleanupBatch(db);

    console.log(JSON.stringify({
      mode:'READ_ONLY',
      eligibleCount:paths.length,
      eligiblePaths:paths
    },null,2));

  }else if(args[0]==='--reconcile'){
    const count=await reconcileUploads(db);

    console.log(JSON.stringify({
      mode:'APPROVED_UPLOAD_RECONCILIATION',
      retiredUploads:count
    },null,2));

  }else{
    const result=await cleanupImage(db,args[1]);

    console.log(JSON.stringify({
      mode:'APPROVED_SINGLE_IMAGE_CLEANUP',
      ...result
    },null,2));
  }

}catch(error){
  console.error(
    'CLEANUP NOT CONFIRMED:',
    error.message
  );

  process.exitCode=1;
}
