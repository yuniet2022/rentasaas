import { useState } from 'react';
import ReservationPaymentLinks from './ReservationPaymentLinks';
import ReservationForm from '@/components/ReservationForm';
import { Button } from '@/components/ui/button';
import { formatChargeAmount, paymentStatusLabels, stripeTestLabels, type Booking } from '@/types/user';
import { useData } from '@/contexts/DataContext';
import { bookingsAPI } from '@/services/api';
import { toast } from 'sonner';
import { navigateTo } from '@/navigation';

const statusLabels = { pending: 'Pendiente', confirmed: 'Confirmada', cancelled: 'Cancelada', completed: 'Completada' };

const whatsappLabels = {
  pending: 'En cola',
  sending: 'Enviando',
  accepted: 'Aceptado por WhatsApp',
  failed: 'Rechazado por WhatsApp',
  unknown: 'Envío sin confirmar',
};

export default function OwnerReservations() {
  const { bookings, managedProperties, managedPropertiesStatus, reloadManagedProperties, fetchBookings } = useData();
  const [showForm, setShowForm] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  async function decide(id: string, status: 'confirmed' | 'cancelled') {
    setUpdatingId(id);
    try {
      await bookingsAPI.setStatus(id, status);
      await fetchBookings();
      toast.success(status === 'confirmed' ? 'Reserva confirmada' : 'Solicitud rechazada');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la reserva');
    } finally {
      setUpdatingId(null);
    }
  }

  async function sendWhatsApp(booking: Booking) {
    if (!window.confirm(`¿${booking.guestName} autorizó recibir el enlace de la reserva en ${booking.guestPhone}?`)) return;
    setUpdatingId(booking.id);
    try {
      await bookingsAPI.sendWhatsApp(booking.id);
      toast.success('Mensaje en cola para enviar por WhatsApp');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo programar el envío');
    } finally {
      await fetchBookings();
      setUpdatingId(null);
    }
  }

  const ordered = [...bookings].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Reservas</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void fetchBookings()}>Actualizar</Button>
          {managedPropertiesStatus === 'ready' && managedProperties.length > 0 && (
            <Button onClick={() => setShowForm(value => !value)}>{showForm ? 'Cerrar formulario' : 'Agregar reserva'}</Button>
          )}
        </div>
      </header>
      {managedPropertiesStatus === 'loading' && <p role="status">Cargando tus alojamientos…</p>}
      {managedPropertiesStatus === 'error' && (
        <div className="space-y-2" role="alert">
          <p>No pudimos cargar tus alojamientos.</p>
          <Button variant="outline" onClick={reloadManagedProperties}>Reintentar</Button>
        </div>
      )}
      {managedPropertiesStatus === 'ready' && managedProperties.length === 0 && (
        <div className="space-y-2">
          <p>Para agregar una reserva, necesitas un alojamiento asignado a tu cuenta. Si ya existe, pide al administrador que te asigne como dueño desde Propiedades.</p>
          <Button onClick={() => navigateTo('/dashboard/my-properties/new')}>Agregar alojamiento nuevo</Button>
        </div>
      )}
      {showForm && managedPropertiesStatus === 'ready' && managedProperties.length > 0 && (
        <section className="max-w-xl space-y-4 rounded-xl border bg-white p-5">
          <h2 className="text-lg font-semibold">Registrar una reserva</h2>
          <ReservationForm properties={managedProperties} manual onSaved={() => setShowForm(false)} />
        </section>
      )}
      {ordered.length === 0 && <p className="text-gray-600">Todavía no hay reservas en tus alojamientos.</p>}
      {ordered.map(booking => (
        <article className="space-y-2 rounded-xl border bg-white p-4" key={booking.id}>
          <div className="flex flex-wrap justify-between gap-2">
            <h2 className="font-semibold">{booking.propertyTitle || 'Alojamiento'}</h2>
            <span className="text-sm">{statusLabels[booking.status]}</span>
          </div>
          <p className="text-sm text-gray-700">{booking.guestName} · {String(booking.checkIn).slice(0, 10)} al {String(booking.checkOut).slice(0, 10)}</p>
          <p className="text-sm text-gray-600">
            {booking.source === 'booking' ? 'Booking.com' : 'Directa'}{booking.externalId ? ` · N.º ${booking.externalId}` : ''}
          </p>
          {booking.chargeCurrency && <p className="text-sm text-gray-700">Importe: {formatChargeAmount(booking.totalPrice, booking.chargeCurrency)}</p>}
          {booking.source === 'booking' && <p className="text-sm text-gray-600">
            Cobro: {booking.paymentCollector === 'lodging' ? 'A cargo del alojamiento' : booking.paymentCollector === 'booking' ? 'A cargo de Booking.com' : 'Por verificar'}
          </p>}
          <p className="text-sm text-gray-600">Pago: {paymentStatusLabels[booking.paymentStatus || 'unpaid']}</p>
          {booking.stripeTestStatus && <p className="text-sm text-gray-600">Prueba de Stripe · {stripeTestLabels[booking.stripeTestStatus]}</p>}
          {booking.guestPhone && <p className="text-sm text-gray-600">{booking.guestPhone}</p>}
          {(booking.canSendWhatsApp || booking.whatsappStatus) && (
            <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-sm">
              <span>WhatsApp · {booking.whatsappStatus ? whatsappLabels[booking.whatsappStatus] : 'Sin envío registrado'}</span>
              {booking.canSendWhatsApp && !booking.whatsappConfigured && (
                <span className="text-gray-600">WhatsApp Business pendiente de configurar</span>
              )}
              {booking.canSendWhatsApp && booking.whatsappConfigured && (
                !booking.guestPhone ? <span className="text-gray-600">Falta el teléfono del huésped</span> :
                (!booking.whatsappStatus || booking.whatsappStatus === 'failed') && (
                  <Button size="sm" variant="outline" disabled={updatingId !== null} onClick={() => void sendWhatsApp(booking)}>
                    {booking.whatsappStatus === 'failed' ? 'Reintentar WhatsApp' : 'Enviar WhatsApp'}
                  </Button>
                )
              )}
            </div>
          )}
          {booking.status === 'pending' && ['unpaid', 'failed', 'cancelled'].includes(booking.paymentStatus || 'unpaid') && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={updatingId !== null} onClick={() => void decide(booking.id, 'confirmed')}>Confirmar</Button>
              <Button size="sm" variant="outline" disabled={updatingId !== null} onClick={() => {
                if (window.confirm('¿Rechazar esta solicitud de reserva?')) void decide(booking.id, 'cancelled');
              }}>Rechazar</Button>
            </div>
          )}
          <ReservationPaymentLinks booking={booking} refresh={fetchBookings} />
        </article>
      ))}
    </div>
  );
}
