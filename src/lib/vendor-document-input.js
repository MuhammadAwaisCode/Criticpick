export const MAX_DOCUMENT_BYTES=5*1024*1024;
export const documentTypes={identity_front:'Identity document — front',identity_back:'Identity document — back',address_proof:'Business address evidence',tax_registration:'NTN / tax registration evidence',business_registration:'Business registration certificate',partnership_deed:'Partnership deed',representative_authorization:'Representative authorization'};
export const mimeExtensions={'application/pdf':'.pdf','image/jpeg':'.jpg','image/png':'.png'};
export function documentOptions(draft){
 const required=['identity_front','identity_back','address_proof'];
 if(draft?.taxRegistrationStatus==='registered') required.push('tax_registration');
 if(draft?.businessType==='company') required.push('business_registration','representative_authorization');
 if(draft?.businessType==='partnership') required.push('partnership_deed');
 return Object.keys(documentTypes).map(type=>({type,label:documentTypes[type],required:required.includes(type)})).sort((a,b)=>Number(b.required)-Number(a.required));
}
export function validateDocument(file){
 if(!file||!Object.hasOwn(mimeExtensions,file.type)) return 'Choose a PDF, JPEG or PNG document.';
 if(!Number.isSafeInteger(file.size)||file.size<1||file.size>MAX_DOCUMENT_BYTES) return 'Choose a nonempty document of at most 5 MiB.';
 return null;
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function validReservation(slot,owner,request,mime){return !!slot&&uuid.test(owner)&&uuid.test(request)&&uuid.test(slot.id)&&typeof slot.uploaded==='boolean'&&Object.hasOwn(mimeExtensions,mime)&&slot.path===`${owner}/${request}/${slot.id}${mimeExtensions[mime]}`;}
export function validDocumentList(rows){return Array.isArray(rows)&&rows.length<=Object.keys(documentTypes).length&&new Set(rows.map(d=>d?.type)).size===rows.length&&rows.every(d=>d&&uuid.test(d.id)&&Object.hasOwn(documentTypes,d.type)&&Object.hasOwn(mimeExtensions,d.mime)&&Number.isSafeInteger(d.size)&&d.size>0&&d.size<=MAX_DOCUMENT_BYTES&&['pending','clean','infected','error'].includes(d.scanStatus)&&['pending','verified','rejected'].includes(d.reviewStatus)&&typeof d.uploaded==='boolean');}
export function documentStatus(doc){if(!doc)return 'Not added';if(!doc.uploaded)return 'Upload not confirmed';if(doc.scanStatus==='infected')return 'Security check flagged file — replace';if(doc.scanStatus==='error')return 'Security check failed — replace';if(doc.scanStatus==='pending')return 'Security check pending';return doc.reviewStatus==='verified'?'Verified':doc.reviewStatus==='rejected'?'Correction required':'Security check passed';}
