import { useCallback, useEffect, useState } from 'react';
import { formatChargeAmount, paymentStatusLabels } from '@/types/user';
import { Button } from '@/components/ui/button';
import { guestBookingAPI, type GuestBooking } from '@/services/api';

export default function GuestBookingPage() {
  const [booking, setBooking] = useState<GuestBooking | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const token = new URLSearchParams(window.location.hash.slice(1)).get('reserva');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (!token) throw new Error('Falta el enlace de la reserva');
      setBooking(await guestBookingAPI.get(token));
    } catch (error) {
      setBooking(null);
      setError(error instanceof Error ? error.message : 'No se pudo consultar la reserva');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <main className="mx-auto max-w-xl px-6 py-12">
      <h1 className="mb-6 text-3xl font-semibold">Datos de tu reserva</h1>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {!booking && loading && <p role="status">Consultando reserva…</p>}
      {booking && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 rounded-lg border p-5">
          <dt>Huésped</dt><dd>{booking.guestName || 'Sin registrar'}</dd>
          <dt>Alojamiento</dt><dd>{booking.propertyName}</dd>
          <dt>Entrada</dt><dd><time dateTime={booking.checkIn}>{booking.checkIn.split('-').reverse().join('/')}</time></dd>
          <dt>Salida</dt><dd><time dateTime={booking.checkOut}>{booking.checkOut.split('-').reverse().join('/')}</time></dd>
          <dt>Teléfono registrado</dt><dd>{booking.guestPhone || 'Sin registrar'}</dd>
          {booking.chargeCurrency && booking.totalPrice !== null && (
            <><dt>Importe de la reserva</dt><dd>{formatChargeAmount(booking.totalPrice, booking.chargeCurrency)}</dd></>
          )}
          {booking.paymentCollector === 'booking' && <><dt>Cobro</dt><dd>A cargo de Booking.com</dd></>}
          <dt>Estado del pago</dt><dd aria-live="polite">{paymentStatusLabels[booking.paymentStatus] || 'Por verificar'}</dd>
        </dl>
      )}
      {token && (
        <Button className="mt-6" variant="outline" disabled={loading} onClick={() => void refresh()}>
          {loading ? 'Consultando…' : 'Actualizar estado'}
        </Button>
      )}
    </main>
  );
}
