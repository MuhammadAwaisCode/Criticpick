import Link from 'next/link';
import LogisticsRequestPanel from '@/components/LogisticsRequestPanel';
export default function Page(){return <><div className="max-w-6xl mx-auto p-4 flex flex-wrap gap-2"><Link href="/superadmin/finance-reconciliation" className="inline-block border rounded-lg px-3 py-2 text-sm">Financial reconciliation</Link><Link href="/superadmin/postex-readiness" prefetch={false} className="inline-block border rounded-lg px-3 py-2 text-sm">PostEx readiness</Link></div><LogisticsRequestPanel mode="admin"/></>;}
