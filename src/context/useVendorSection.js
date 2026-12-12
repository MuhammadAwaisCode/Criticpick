'use client';
import {useEffect,useState} from 'react';
import {readAccountSection,saveAccountSection} from '@/actions/vendorAccountSettings';

export function useVendorSection(section, owner) {
  const [record,setRecord] = useState(null);
  useEffect(()=>{
    let active=true;
    setRecord(null);
    if (owner) readAccountSection(section).then(result=>{
      if(active) setRecord({...result,owner});
    }).catch(()=>{if(active) setRecord({owner,success:false,error:'Could not load settings.'});});
    return ()=>{active=false;};
  },[section,owner]);
  const current = record?.owner === owner ? record : null;
  async function save(fields) {
    if (!current?.success) return {success:false,error:'Reload settings before saving.'};
    const result = await saveAccountSection(section,current.revision,fields);
    if (result.success) setRecord({...result,owner});
    return result;
  }
  return {record:current,save};
}