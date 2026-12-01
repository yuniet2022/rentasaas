import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useData } from '@/contexts/DataContext';
import { navigateTo } from '@/navigation';
import { formatChargeAmount, type Property } from '@/types/user';

export default function OwnerProperties() {
  const { managedProperties, managedPropertiesStatus, reloadManagedProperties, publishProperty, deleteProperty } = useData();
  const [busy, setBusy] = useState(false);

  async function changeListing(property: Property, action: 'publish' | 'delete') {
    if (action === 'delete' && !window.confirm(`¿Eliminar «${property.title}»? Se conservarán sus reservas.`)) return;
    setBusy(true);
    try {
      await (action === 'publish' ? publishProperty(property.id) : deleteProperty(property.id));
      toast.success(action === 'publish' ? 'Propiedad publicada' : 'Propiedad eliminada');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la propiedad');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Mis propiedades</h1>
        <Button onClick={() => navigateTo('/dashboard/my-properties/new')}>Agregar alojamiento</Button>
      </header>
      {managedPropertiesStatus === 'loading' && <p role="status">Cargando alojamientos…</p>}
      {managedPropertiesStatus === 'error' && (
        <div className="space-y-2" role="alert">
          <p>No se pudieron cargar los alojamientos.</p>
          <Button variant="outline" onClick={reloadManagedProperties}>Reintentar</Button>
        </div>
      )}
      {managedPropertiesStatus === 'ready' && managedProperties.length === 0 && <p>Todavía no tienes alojamientos.</p>}
      {managedPropertiesStatus === 'ready' && managedProperties.map(property => (
        <article key={property.id} className="flex flex-wrap items-center gap-4 rounded-xl border bg-white p-4">
          {property.images[0] && <img src={property.images[0]} alt="" loading="lazy" className="h-20 w-20 rounded-lg object-cover" />}
          <div className="min-w-48 flex-1">
            <h2 className="font-semibold">{property.title}</h2>
            <p className="text-sm text-gray-600">{property.location} · {property.isActive ? 'Publicado' : 'Borrador'}</p>
            <p className="text-sm">{property.rateCurrency ? `${formatChargeAmount(property.pricePerNight, property.rateCurrency)} por noche` : 'Tarifa por confirmar'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!property.isActive && property.rateCurrency && (
              <Button size="sm" disabled={busy} onClick={() => void changeListing(property, 'publish')}>Publicar</Button>
            )}
            <Button size="sm" variant="outline" onClick={() => navigateTo(`/dashboard/my-properties/${property.id}/edit`)}>Editar</Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => void changeListing(property, 'delete')}>Eliminar</Button>
          </div>
        </article>
      ))}
    </section>
  );
}
