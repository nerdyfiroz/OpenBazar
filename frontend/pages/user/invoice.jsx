import Link from 'next/link';
import MarketplaceLayout from '../../components/MarketplaceLayout';
import SEO from '../../components/SEO';

export default function Invoice() {
  return (
    <MarketplaceLayout>
      <SEO title="Invoice Center" description="View and download your OpenBazar invoices." canonical="/user/invoice" noindex />
      <main className="mx-auto max-w-2xl p-6"><div className="card p-6">
        <h1 className="text-2xl font-black">Invoice Center</h1>
        <p className="mt-2 text-sm text-slate-600">Invoices are generated per order. Visit your orders to download them.</p>
        <Link href="/user/orders" className="btn-primary mt-4 inline-block">Go to Orders</Link>
      </div>
      </main>
    </MarketplaceLayout>
  );
}
