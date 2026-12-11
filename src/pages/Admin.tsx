import { useEffect } from 'react';
import { AdminPanel } from '../components/admin/AdminPanel';

export function Admin() {
  useEffect(() => {
    document.title = 'Booking admin';
    let meta = document.querySelector('meta[name="robots"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'robots');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', 'noindex');
  }, []);

  return (
    <AdminPanel
      onClose={() => {
        window.location.href = '/';
      }}
    />
  );
}
