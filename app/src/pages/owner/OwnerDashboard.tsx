import { useData } from '@/contexts/DataContext';
import { Card, CardContent } from '@/components/ui/card';
import { navigateTo } from '@/navigation';
import { Button } from '@/components/ui/button';

export default function OwnerDashboard() {
  const { managedProperties, managedPropertiesStatus, bookings, bookingsStatus } = useData();
  const cards = [
    { label: 'Alojamientos publicados', value: managedProperties.filter(property => property.isActive).length, ready: managedPropertiesStatus === 'ready', path: '/dashboard/my-properties' },
    { label: 'Alojamientos en borrador', value: managedProperties.filter(property => !property.isActive).length, ready: managedPropertiesStatus === 'ready', path: '/dashboard/my-properties' },
    { label: 'Solicitudes pendientes', value: bookings.filter(booking => booking.status === 'pending').length, ready: bookingsStatus === 'ready', path: '/dashboard/bookings' },
  ];
  return (
    <section className="space-y-5">
      <h1 className="text-2xl font-bold">Mi Dashboard</h1>
      {(managedPropertiesStatus === 'error' || bookingsStatus === 'error') && <p role="alert">Algunos datos no se pudieron cargar.</p>}
      <div className="grid gap-4 md:grid-cols-3">
        {cards.map(card => (
          <Card key={card.label}>
            <CardContent className="p-5">
              <p className="text-2xl font-bold">{card.ready ? card.value : '—'}</p>
              <Button className="h-auto p-0 text-left" variant="link" onClick={() => navigateTo(card.path)}>{card.label}</Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
