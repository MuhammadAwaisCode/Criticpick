const bucket='product-image-drafts';

const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

const pattern=new RegExp(
  '^'+uuid+'/'+uuid+'/'+uuid+'[.](jpg|jpeg|png|webp)$'
);

function validPath(path){
  return typeof path==='string' && pattern.test(path);
}

export async function getCleanupBatch(db){
  const {data,error}=await db.rpc(
    'cp_media_cleanup_batch'
  );

  if(
    error||
    !Array.isArray(data)||
    data.length>20||
    !data.every(validPath)||
    new Set(data).size!==data.length
  ){
    throw Error('Cleanup queue could not be verified.');
  }

  return data;
}

export async function cleanupImage(db,path){
  if(!validPath(path)){
    throw Error('Invalid cleanup path.');
  }

  const batch=await getCleanupBatch(db);

  if(!batch.includes(path)){
    throw Error('Path is not in the eligible cleanup queue.');
  }

  const permission=await db.rpc(
    'cp_media_cleanup_allowed',
    {p_path:path}
  );

  if(permission.error||permission.data!==true){
    throw Error('Cleanup permission denied.');
  }

  const removal=await db.storage
    .from(bucket)
    .remove([path]);

  if(removal.error||!Array.isArray(removal.data)){
    throw Error('Storage removal not confirmed.');
  }

  const confirmation=await db.rpc(
    'cp_media_cleanup_confirm',
    {p_path:path}
  );

  if(confirmation.error||confirmation.data!==true){
    throw Error('Storage cleanup remains unconfirmed.');
  }

  return {
    path,
    storageEntriesReturned:removal.data.length,
    metadataAbsent:true
  };
}


export async function reconcileUploads(db){
  const {data,error}=await db.rpc(
    'cp_retire_expired_uploads'
  );

  if(
    error||
    !Number.isInteger(data)||
    data<0||
    data>20
  ){
    throw Error('Upload reconciliation not confirmed.');
  }

  return data;
}
