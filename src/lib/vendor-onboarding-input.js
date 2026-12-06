export const businessTypes = { individual: 'Individual seller', sole_proprietor: 'Sole proprietor', partnership: 'Partnership', company: 'Registered company' };
export const provinces = ['Punjab','Sindh','Khyber Pakhtunkhwa','Balochistan','Islamabad Capital Territory','Gilgit-Baltistan','Azad Jammu and Kashmir'];
export const taxStatuses = { registered: 'Registered for tax', not_registered: 'Not registered', unsure: 'Unsure / need guidance' };
export const initialDraft = { legalBusinessName:'',storeName:'',businessType:'',taxRegistrationStatus:'',businessDetails:'',fullName:'',phone:'',province:'',city:'',businessAddress:'' };
export function normalizePhone(value) {
  if (typeof value !== 'string' || value.length > 50 || !/^[+0-9 ()-]+$/.test(value)) return '';
  const compact=value.replace(/[ ()-]/g,'');
  const phone=compact.startsWith('0') ? '+92'+compact.slice(1) : compact;
  return /^\+92[1-9][0-9]{8,9}$/.test(phone) ? phone : '';
}
export function validateOnboarding(input, step) {
  const errors={};
  const fields=step===0?['legalBusinessName','storeName','businessType','taxRegistrationStatus','businessDetails']:step===1?['fullName','phone','province','city','businessAddress']:Object.keys(initialDraft);
  const limits={legalBusinessName:[2,255],storeName:[2,255],businessDetails:[20,4000],fullName:[2,255],city:[2,100],businessAddress:[10,500]};
  for(const key of fields) {
    const value=input?.[key];
    if(limits[key]) {
      const [min,max]=limits[key];
      if(typeof value!=='string'||value.trim().length<min||value.trim().length>max||value.length>max+100) errors[key]=`Enter ${min}–${max} characters.`;
    } else if(key==='phone'&&!normalizePhone(value)) errors[key]='Enter a Pakistani phone number, e.g. +923001234567.';
    else if(key==='businessType'&&!Object.hasOwn(businessTypes,value)) errors[key]='Select a business type.';
    else if(key==='taxRegistrationStatus'&&!Object.hasOwn(taxStatuses,value)) errors[key]='Select a tax registration status.';
    else if(key==='province'&&!provinces.includes(value)) errors[key]='Select a province or territory.';
  }
  return errors;
}
export function onboardingParams(input,revision) {
  if(Object.keys(validateOnboarding(input)).length) throw new Error('Correct the highlighted business and contact fields.');
  if(revision!==null&&(!Number.isSafeInteger(revision)||revision<1||revision>=2147483647)) throw new Error('Reload the draft before saving.');
  return {p_revision:revision,p_full_name:input.fullName.trim(),p_store_name:input.storeName.trim(),p_phone:normalizePhone(input.phone),p_business_details:input.businessDetails.trim(),p_legal_business_name:input.legalBusinessName.trim(),p_business_type:input.businessType,p_province:input.province,p_city:input.city.trim(),p_business_address:input.businessAddress.trim(),p_tax_registration_status:input.taxRegistrationStatus};
}
export function plannedDocuments(input) {
  const items=['Identity evidence','Business address evidence'];
  if(input?.taxRegistrationStatus==='registered') items.push('NTN / tax registration evidence');
  if(input?.businessType==='partnership') items.push('Partnership deed / applicable registration evidence');
  if(input?.businessType==='company') items.push('Company registration and representative authorization');
  return items;
}
