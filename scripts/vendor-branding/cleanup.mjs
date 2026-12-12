import { getStoreAssetWriter, closeStoreAssetWriter } from '../../src/lib/store-asset-writer.mjs';
try {
  const db = await getStoreAssetWriter();
  const result = await db.rpc('cp_store_asset_cleanup_candidates');
  const id = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
  const path = new RegExp(`^${id}/(?:logo|banner|favicon)/${id}\\.webp$`);
  if (result.error || !Array.isArray(result.data) || result.data.length > 100 || !result.data.every(p => typeof p === 'string' && path.test(p))) throw Error('Invalid cleanup candidate response');
  if (result.data.length) {
    const removed = await db.storage.from('vendor-store-assets').remove(result.data);
    if (removed.error) throw Error('Cleanup was not confirmed');
    // Re-query rather than claiming the requested objects were all removed.
    const after = await db.rpc('cp_store_asset_cleanup_candidates');
    if (after.error || !Array.isArray(after.data) || after.data.some(p => result.data.includes(p))) throw Error('Cleanup requires verification or retry');
  }
  console.log('Cleanup request completed; candidate reconciliation passed for returned page.');
} finally {
  await closeStoreAssetWriter();
}
