'use client';
import Link from 'next/link';
import {useVendor} from '@/context/VendorContext';
import WarehouseManager from '../store/RegisteredWarehouses';

export default function Shipping(){
 const {vendorData}=useVendor();
 return <main className="max-w-5xl mx-auto space-y-5 pb-12"><header><h1 className="text-xl font-bold">Shipping and pickup locations</h1><Link className="underline" href="/vendoradmin/dispatch">Dispatch preparation</Link></header>
 <div className="bg-white border rounded-2xl p-5">{vendorData?.id?<WarehouseManager key={vendorData.id} owner={vendorData.id}/>:<p>Waiting for vendor account.</p>}</div></main>;
}
