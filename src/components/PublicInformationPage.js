import Link from 'next/link';
export default function PublicInformationPage({title,children}) {
  return <section className="flex-1 bg-stone-50"><div className="w-full max-w-4xl mx-auto px-4 py-8 sm:py-12"><article className="bg-white rounded-lg shadow-sm overflow-hidden border border-stone-200"><div className="h-1 bg-purple-800"/><div className="p-6 md:p-10 space-y-4"><h1 className="text-3xl font-black text-purple-950">{title}</h1><div className="max-w-prose text-base leading-7 text-stone-700 space-y-3">{children}</div><Link href="/" className="inline-block rounded-xl bg-purple-600 text-white font-bold px-5 py-2 text-sm">Back to home</Link></div></article></div></section>;
}
