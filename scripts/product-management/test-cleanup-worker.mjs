import assert from 'node:assert/strict';

import {
  getCleanupBatch,
  cleanupImage
} from './media-cleanup.mjs';

const path=
  '10000000-0000-4000-8000-000000000001/'+
  '20000000-0000-4000-8000-000000000001/'+
  '30000000-0000-4000-8000-000000000001.webp';

let deletes=0;

function fixture({
  queue=[path],
  allowed=true,
  removalError=null,
  confirmed=true
}={}){
  return {
    async rpc(name,params){
      switch(name){
        case 'cp_media_cleanup_batch':
          return {data:queue,error:null};

        case 'cp_media_cleanup_allowed':
          assert.equal(params.p_path,path);
          return {data:allowed,error:null};

        case 'cp_media_cleanup_confirm':
          assert.equal(params.p_path,path);
          return {data:confirmed,error:null};

        default:
          throw Error('Unexpected RPC');
      }
    },

    storage:{
      from(bucket){
        assert.equal(bucket,'product-image-drafts');

        return {
          async remove(paths){
            assert.deepEqual(paths,[path]);
            deletes++;

            return {
              data:removalError?null:[{name:path}],
              error:removalError
            };
          }
        };
      }
    }
  };
}

assert.deepEqual(
  await getCleanupBatch(fixture()),
  [path]
);

assert.equal(deletes,0);

console.log('PASS: Read-only queue preview');

await assert.rejects(
  cleanupImage(fixture(),'../../vendor-docs/test.pdf'),
  /Invalid cleanup path/
);

assert.equal(deletes,0);

console.log('PASS: Invalid path rejected');

await assert.rejects(
  cleanupImage(fixture({queue:[]}),path),
  /not in the eligible cleanup queue/
);

assert.equal(deletes,0);

console.log('PASS: Unqueued path rejected');

await assert.rejects(
  cleanupImage(fixture({allowed:false}),path),
  /permission denied/
);

assert.equal(deletes,0);

console.log('PASS: Unauthorized deletion blocked');

await assert.rejects(
  cleanupImage(
    fixture({
      removalError:{message:'Test failure'}
    }),
    path
  ),
  /removal not confirmed/
);

console.log('PASS: Storage API failure handled');

await assert.rejects(
  cleanupImage(
    fixture({confirmed:false}),
    path
  ),
  /remains unconfirmed/
);

console.log('PASS: False cleanup success prevented');

const result=await cleanupImage(
  fixture(),path
);

assert.equal(result.metadataAbsent,true);
assert.equal(result.path,path);

console.log('PASS: Cleanup confirmation');

await assert.rejects(
  getCleanupBatch(fixture({queue:[path,path]})),
  /queue could not be verified/
);

console.log('PASS: Invalid queue rejected');

console.log('ALL CLEANUP WORKER TESTS PASSED');
