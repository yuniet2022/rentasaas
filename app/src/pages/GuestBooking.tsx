import { useCallback, useEffect, useState } from 'react';
import { formatChargeAmount, paymentStatusLabels, stripeTestLabels, externalPaymentNames } from '@/types/user';
import { Button } from '@/components/ui/button';
import { guestBookingAPI, type GuestBooking } from '@/services/api';

const stripeReturnKey = 'rentasaas-stripe-guest-return';

export default function GuestBookingPage() {
  const [booking, setBooking] = useState<GuestBooking | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [startingPayment, setStartingPayment] = useState(false);
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reserva')
    || sessionStorage.getItem(stripeReturnKey));

  useEffect(() => {
    if (!token || !sessionStorage.getItem(stripeReturnKey)) return;
    if (!window.location.hash) window.history.replaceState(null, '', `/reserva#reserva=${encodeURIComponent(token)}`);
    sessionStorage.removeItem(stripeReturnKey);
  }, [token]);

  async function pay() {
    if (!token || startingPayment) return;
    setStartingPayment(true);
    setError('');
    try {
      const { url } = await guestBookingAPI.startStripe(token);
      sessionStorage.setItem(stripeReturnKey, token);
      window.location.assign(url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo abrir Stripe');
      setStartingPayment(false);
    }
  }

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
          {booking.stripeTestStatus && (
            <><dt>Prueba de Stripe</dt><dd aria-live="polite">{stripeTestLabels[booking.stripeTestStatus]}</dd></>
          )}
          <dt>Estado del pago</dt><dd aria-live="polite">{paymentStatusLabels[booking.paymentStatus] || 'Por verificar'}</dd>
        </dl>
      )}
      {booking?.stripeAvailable && (
        <div className="mt-6 space-y-2">
          {booking.stripeMode === 'test' && <p className="text-sm text-gray-700">Modo de prueba de Stripe. Usa solo tarjetas de prueba.</p>}
          <Button disabled={startingPayment || loading} onClick={() => void pay()}>
            {startingPayment ? 'Abriendo Stripe…' : booking.stripeMode === 'test' ? 'Abrir pago de prueba' : 'Pagar con Stripe'}
          </Button>
        </div>
      )}
      {!!booking?.externalPaymentLinks?.length && (
        <section className="mt-6 space-y-3" aria-label="Otros métodos de pago">
          <p className="text-sm text-gray-700">Elige un solo método para pagar. Para estos enlaces externos, el alojamiento verifica el pago en su cuenta.</p>
          <div className="flex flex-wrap gap-2">
            {booking.externalPaymentLinks.map(link => (
              <Button key={link.provider} asChild variant="outline">
                <a href={link.url} target="_blank" rel="noopener noreferrer">Pagar con {externalPaymentNames[link.provider]}</a>
              </Button>
            ))}
          </div>
        </section>
      )}
      {token && (
        <Button className="mt-6" variant="outline" disabled={loading} onClick={() => void refresh()}>
          {loading ? 'Consultando…' : 'Actualizar estado'}
        </Button>
      )}
    </main>
  );
}
