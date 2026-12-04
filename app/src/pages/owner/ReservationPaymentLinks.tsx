import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { bookingsAPI } from '@/services/api';
import { externalPaymentNames, formatChargeAmount, type Booking, type ExternalPaymentProvider } from '@/types/user';

const providersByCurrency = { USD: ['paypal'], CLP: ['mercadopago', 'webpay'] } as const;

export default function ReservationPaymentLinks({ booking, refresh }: { booking: Booking; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const currency = booking.chargeCurrency;
  if (!currency || booking.status !== 'confirmed' || Number(booking.totalPrice) <= 0 ||
      (booking.source === 'booking' && booking.paymentCollector !== 'lodging') ||
      !['direct', 'booking'].includes(booking.source ?? '') ||
      ['pending', 'completed'].includes(booking.paymentStatus ?? '')) return null;

  async function save(provider: ExternalPaymentProvider, url: string | null) {
    setBusy(true);
    try {
      await bookingsAPI.setPaymentLink(booking.id, provider, url);
      await refresh();
      toast.success(url ? 'Enlace de pago guardado' : 'Enlace de pago retirado');
    } catch (failure) {
      toast.error(failure instanceof Error ? failure.message : 'No se pudo guardar el enlace');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, provider: ExternalPaymentProvider) {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget).get('url') ?? '').trim();
    if (url && !busy) void save(provider, url);
  }

  return (
    <details className="border-t pt-2">
      <summary className="cursor-pointer text-sm font-medium">Enlaces de pago</summary>
      <div className="mt-2 space-y-3 text-sm">
        <p>Genera el enlace en tu cuenta del proveedor para esta reserva por {formatChargeAmount(booking.totalPrice, currency)}. Verifica el abono en el proveedor.</p>
        {providersByCurrency[currency].map(provider => {
          const url = booking.externalPaymentLinks?.find(link => link.provider === provider)?.url;
          return (
            <form key={`${provider}-${url ?? ''}`} className="flex flex-wrap items-end gap-2"
              onSubmit={event => submit(event, provider)}>
              <label className="block min-w-52 flex-1">
                {externalPaymentNames[provider]}
                <Input type="url" name="url" placeholder="https://" defaultValue={url} maxLength={1500} required />
              </label>
              <Button size="sm" disabled={busy}>Guardar enlace</Button>
              {url && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void save(provider, null)}>Retirar</Button>}
            </form>
          );
        })}
      </div>
    </details>
  );
}
