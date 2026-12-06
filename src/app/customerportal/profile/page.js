'use client';

import React, { useState } from 'react';
import { FiPlus, FiStar, FiTrash2, FiMapPin, FiGlobe } from 'react-icons/fi';
import { removeCustomerAddress, updateCustomerCurrency, saveCustomerAddress, setCustomerDefaultAddress } from '@/actions/customerActions';
import { mapAddress, useCustomerSection } from '@/lib/customer-portal';

export default function ProfilePage() {
  const { rows: addresses, setRows: setAddresses, currency, setCurrency, loading, loadError, feedback, busy, runMutation } = useCustomerSection('addresses');
  const [editing,setEditing] = useState(null);
  const handleCurrencyChange = value => runMutation(() => updateCustomerCurrency(value), () => setCurrency(value), 'Display preference saved.');
  const handleDelete = id => runMutation(() => removeCustomerAddress(id), () => setAddresses(prev => prev.filter(a => a.id !== id)), 'Address removed.');
  const handleSetDefault = id => runMutation(() => setCustomerDefaultAddress(id), result => setAddresses(prev => prev.map(a => ({...a,isDefault:a.id===result.row.id}))), 'Default address saved.');
  const handleSave = e => {
    e.preventDefault();
    const fields=Object.fromEntries(new FormData(e.currentTarget));
    runMutation(() => saveCustomerAddress(editing.id,fields), result => {
      const row=mapAddress(result.row);
      setAddresses(prev=>[row,...prev.filter(a=>a.id!==row.id).map(a=>row.isDefault?{...a,isDefault:false}:a)]);
      setEditing(null);
    }, 'Address saved.');
  };
  if (loading) return <p role="status">Loading profile...</p>;
  if (loadError || addresses === null) return <p role="alert">{loadError || 'Unable to load profile.'}</p>;
  return (
      <div className="space-y-8 animate-fade-in">
        {feedback && <p role={feedback.error ? "alert" : "status"} className={feedback.error ? "text-red-600" : "text-green-700"}>{feedback.message}</p>}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-5 border-b border-slate-100 pb-4">
            <FiGlobe className="text-xl text-green-600" />
            <h2 className="text-lg font-bold text-slate-900">Regional Settings</h2>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase mb-2 block">Display Currency</label>
            <select 
              value={currency}
              disabled={busy} 
              onChange={(e) => handleCurrencyChange(e.target.value)}
              className="w-full sm:w-64 px-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-green-500 outline-none bg-slate-50"
            >
              <option value="" disabled>Select currency</option>
              <option value="USD">🇺🇸 USD - US Dollar</option>
              <option value="PKR">🇵🇰 PKR - Pakistani Rupee</option>
              <option value="EUR">🇪🇺 EUR - Euro</option>
              <option value="GBP">🇬🇧 GBP - British Pound</option>
            </select>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
               <FiMapPin className="text-xl text-green-600" />
               <h2 className="text-lg font-bold text-slate-900">Address Ledger</h2>
            </div>
            <button type="button" disabled={busy} onClick={() => setEditing({id:null})} className="bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition-colors flex items-center gap-2">
              <FiPlus size={16} /> Add Address
            </button>
          </div>
          {editing && <form key={editing.id||'new'} onSubmit={handleSave} className="bg-white border rounded-2xl p-5 space-y-3">
            <h3 className="font-bold">{editing.id?'Edit':'Add'} Pakistan delivery address</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {Object.entries({name:120,street:300,city:100,state:100,postal:20,phone:30}).map(([key,max])=><label className="text-sm capitalize" key={key}>{key}<input className="block w-full border rounded-lg p-2" name={key} defaultValue={editing[key]||''} maxLength={max} required={['name','street','city','phone'].includes(key)} disabled={busy} type={key==='phone'?'tel':'text'}/></label>)}
            </div>
            <p className="text-xs text-slate-500">A delivery phone number is not an OTP verification.</p>
            <button disabled={busy} className="bg-slate-900 text-white rounded-lg px-4 py-2">Save address</button> <button type="button" disabled={busy} onClick={()=>setEditing(null)} className="underline text-sm">Cancel</button>
          </form>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {addresses === null && <p role="alert">Unable to load addresses.</p>}
            {addresses?.length === 0 && <p className="text-sm text-slate-400">No saved addresses.</p>}
            {addresses?.map((a) => (
              <div key={a.id} className={`bg-white rounded-2xl p-5 border shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow ${a.isDefault ? 'border-green-300 bg-green-50/20' : 'border-slate-200'}`}>
                <div>
                  <div className="flex justify-between items-start gap-2 mb-3">
                    <div>
                      <p className="font-bold text-slate-900">{a.name}</p>
                      <p className="text-xs font-semibold text-slate-400 mt-0.5">{a.countryLabel}</p>
                    </div>
                    {a.isDefault && (
                      <span className="bg-green-100 text-green-700 text-[10px] font-black uppercase tracking-wide px-2 py-1 rounded-md flex items-center gap-1">
                        <FiStar /> Default
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-600 font-medium leading-relaxed">
                    {a.street}<br />{a.city}{a.state ? `, ${a.state}` : ''} {a.postal}<br />
                    <span className="text-slate-400 text-xs font-semibold block mt-2">📞 {a.phone}</span>
                  </p>
                </div>
                <div className="flex gap-4 mt-5 pt-4 border-t border-slate-100 text-sm font-bold">
                  {!a.isDefault && (
                    <button disabled={busy} onClick={()=>handleSetDefault(a.id)} className="text-green-600 hover:text-green-700 transition-colors">
                      Set Default
                    </button>
                  )}
                  <button disabled={busy} onClick={()=>setEditing(a)} className="text-slate-700">Edit</button>
                  <button disabled={busy} onClick={() => handleDelete(a.id)} className="text-red-500 hover:text-red-600 ml-auto transition-colors flex items-center gap-1">
                    <FiTrash2 /> Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
}
