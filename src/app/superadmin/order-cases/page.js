import Link from 'next/link';
import OrderCasePanel from '@/components/OrderCasePanel';
export default function Page(){return <><div className="max-w-6xl mx-auto p-4"><Link href="/superadmin/logistics" className="inline-block border rounded-lg px-3 py-2 text-sm">Logistics request review</Link></div><OrderCasePanel mode="admin"/></>;}
