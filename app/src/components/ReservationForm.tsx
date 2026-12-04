import { useEffect, useState, type FormEvent } from 'react';
import { format } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { authAPI, configAPI } from '@/services/api';
import type { ChargeCurrency, PaymentCollector, Property } from '@/types/user';
import { toast } from 'sonner';

interface ReservationFormProps {
  properties: Property[];
  manual?: boolean;
  initialCheckIn?: Date;
  initialCheckOut?: Date;
  initialGuests?: number;
  onSaved?: () => void;
}

const fieldClass = 'block text-sm font-medium';
const selectClass = 'mt-1 block h-10 w-full rounded-md border bg-white px-3';

export default function ReservationForm({
  properties, manual = false, initialCheckIn, initialCheckOut, initialGuests, onSaved,
}: ReservationFormProps) {
  const { user } = useAuth();
  const { addBooking } = useData();
  const [propertyId, setPropertyId] = useState(String(properties.length === 1 ? properties[0].id : ''));
  const [currency, setCurrency] = useState<ChargeCurrency>(user?.preferredCurrency ?? 'CLP');
  const [collector, setCollector] = useState<PaymentCollector>('unknown');
  const [source, setSource] = useState<'direct' | 'booking'>('direct');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [whatsappEnabled, setWhatsappEnabled] = useState(false);
  const eligibleForWhatsApp = !manual || (source === 'booking' && collector === 'lodging');
  const property = properties.find(item => String(item.id) === propertyId);

  useEffect(() => {
    let active = true;
    setWhatsappEnabled(false);
    const load = manual ? authAPI.getWhatsAppConnection().then(data => data.available && Boolean(data.account))
      : propertyId ? configAPI.getPaymentConfig(propertyId).then(config => config.whatsapp_booking_enabled === true)
      : Promise.resolve(false);
    load.then(enabled => {
      if (active) setWhatsappEnabled(enabled);
    }).catch(() => {});
    return () => { active = false; };
  }, [manual, propertyId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const field = (name: string) => String(data.get(name) ?? '').trim();
    setBusy(true);
    setError('');
    try {
      await addBooking({
        propertyId, source, manual, externalId: source === 'booking' ? field('externalId') : undefined,
        checkIn: field('checkIn'), checkOut: field('checkOut'), guests: Number(field('guests')),
        guestName: field('guestName'), guestEmail: field('guestEmail'), guestPhone: field('guestPhone'),
        totalPrice: manual ? Number(field('totalPrice')) : undefined,
        chargeCurrency: manual ? currency : undefined,
        paymentCollector: source === 'booking' ? collector : undefined,
        whatsappOptIn: eligibleForWhatsApp && whatsappEnabled && data.has('whatsappOptIn'),
      });
      if (manual) {
        form.reset();
        setSource('direct');
        setCollector('unknown');
        toast.success('Reserva registrada');
      } else {
        setSaved(true);
      }
      onSaved?.();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar la reserva');
    } finally {
      setBusy(false);
    }
  }

  if (saved) {
    return <p role="status" className="rounded-md bg-teal-50 p-4 text-teal-900">Solicitud enviada. Puedes seguir su estado en Mis reservas.</p>;
  }
  return (
    <form onSubmit={save} className="space-y-4">
      {manual && (
        <>
          <label className={fieldClass}>Alojamiento
            <select className={selectClass} required value={propertyId} onChange={event => setPropertyId(event.target.value)}>
              <option value="">Selecciona un alojamiento</option>
              {properties.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
          <label className={fieldClass}>Origen
            <select className={selectClass} value={source} onChange={event => setSource(event.target.value === 'booking' ? 'booking' : 'direct')}>
              <option value="direct">Directa</option><option value="booking">Booking.com</option>
            </select>
          </label>
          {source === 'booking' && (
            <>
              <label className={fieldClass}>Número de reserva de Booking.com
                <Input name="externalId" maxLength={100} required />
              </label>
              <label className={fieldClass}>Quién cobra según Booking.com
                <select className={selectClass} value={collector} onChange={event => setCollector(event.target.value as PaymentCollector)}>
                  <option value="unknown">Por verificar</option>
                  <option value="lodging">El alojamiento</option>
                  <option value="booking">Booking.com</option>
                </select>
              </label>
            </>
          )}
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldClass}>Entrada
          <Input type="date" name="checkIn" required min={manual ? undefined : format(new Date(), 'yyyy-MM-dd')}
            defaultValue={initialCheckIn && format(initialCheckIn, 'yyyy-MM-dd')} />
        </label>
        <label className={fieldClass}>Salida
          <Input type="date" name="checkOut" required defaultValue={initialCheckOut && format(initialCheckOut, 'yyyy-MM-dd')} />
        </label>
      </div>
      <label className={fieldClass}>Huéspedes
        <Input type="number" name="guests" required min={1} max={property?.guests} defaultValue={initialGuests || 1} />
      </label>
      <label className={fieldClass}>Nombre del huésped
        <Input name="guestName" required maxLength={255} defaultValue={manual ? '' : `${user?.firstName || ''} ${user?.lastName || ''}`.trim()} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={fieldClass}>Correo
          <Input type="email" name="guestEmail" maxLength={255} defaultValue={manual ? '' : user?.email} />
        </label>
        <label className={fieldClass}>Teléfono
          <Input type="tel" name="guestPhone" maxLength={20} defaultValue={manual ? '' : user?.phone} />
        </label>
      </div>
      {eligibleForWhatsApp && whatsappEnabled && (
        <label className="flex items-start gap-2 text-sm">
          <input className="mt-1" type="checkbox" name="whatsappOptIn" />
          {manual
            ? 'El huésped autorizó recibir el enlace de esta reserva por WhatsApp en este número.'
            : 'Quiero recibir el enlace de mi reserva por WhatsApp en este número.'}
        </label>
      )}
      {manual ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={fieldClass}>Moneda de la reserva
            <select className={selectClass} value={currency} onChange={event => setCurrency(event.target.value === 'USD' ? 'USD' : 'CLP')}>
              <option value="CLP">CLP · Peso chileno</option>
              <option value="USD">USD · Dólar estadounidense</option>
            </select>
          </label>
          <label className={fieldClass}>Importe total
            <Input type="number" name="totalPrice" required min={0} max={99999999.99} step={currency === 'CLP' ? '1' : '.01'} />
          </label>
        </div>
      ) : <p className="text-sm text-gray-600">La solicitud queda pendiente y no realiza un cobro.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button disabled={busy || !properties.length}>{busy ? 'Guardando…' : manual ? 'Registrar reserva' : 'Solicitar reserva'}</Button>
    </form>
  );
}
