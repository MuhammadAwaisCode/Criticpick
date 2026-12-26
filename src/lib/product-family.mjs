export function familyError(sku,title){
  if(!/^CPV-/i.test(sku)) return '';
  if(!/^CPV-[A-Z0-9]{1,32}-[A-Z0-9]{1,32}$/.test(sku))
    return 'Use CPV-FAMILY-OPTION with uppercase letters and digits.';
  const parts=title.split(' / ');
  return parts.length===2 && parts.every(x=>x.trim()===x&&x.length)
    ? '' : 'Use Product name / Option as the title.';
}
export function galleryFor(base,options){
  if(!options.length)return base.images;
  return options[0].images.slice(1);
}
export function heroFor(item,gallery,index){
  return index<0 ? item.image : gallery[index];
}
