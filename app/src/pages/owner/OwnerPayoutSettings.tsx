import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { authAPI, type StripeConnection } from '@/services/api';

const states = {
  unavailable: 'Pendiente de habilitar en Rentasaas.',
  disconnected: 'Todavía no has conectado una cuenta receptora.',
  incomplete: 'Completa los datos de tu cuenta receptora en Stripe.',
  review: 'Stripe está revisando la cuenta o necesita información adicional.',
  verified: 'Stripe verificó que la cuenta puede cobrar y recibir depósitos.',
};

export default function OwnerPayoutSettings() {
  const [connection, setConnection] = useState<StripeConnection>();
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      setConnection(await authAPI.getStripeConnection());
    } catch (failure) {
      setConnection(undefined);
      setError(failure instanceof Error ? failure.message : 'No se pudo consultar la cuenta receptora');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function connect() {
    setConnecting(true);
    setError('');
    try {
      const { url } = await authAPI.startStripeOnboarding();
      window.location.assign(url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo abrir Stripe');
      setConnecting(false);
    }
  }

  const canConnect = connection && ['disconnected', 'incomplete', 'review'].includes(connection.state);
  return (
    <section className="space-y-3 rounded-xl border bg-white p-5" aria-labelledby="owner-payments">
      <h2 id="owner-payments" className="text-lg font-semibold">Cobros</h2>
      <h3 className="font-medium">Tarjetas con Stripe</h3>
      {loading ? <p role="status">Consultando Stripe…</p> : connection && (
        <p className="text-sm text-gray-700">{connection.mode === 'test' && 'Modo de prueba. '}{states[connection.state]}</p>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {canConnect && <Button disabled={loading || connecting} onClick={() => void connect()}>
          {connecting ? 'Abriendo Stripe…' : connection.state === 'disconnected' ? 'Conectar Stripe' : 'Continuar en Stripe'}
        </Button>}
        <Button variant="outline" disabled={loading || connecting} onClick={() => void refresh()}>Actualizar estado</Button>
      </div>
      <p className="text-sm text-gray-600">Una vez habilitados los cobros, el huésped podrá pagar con tarjeta desde el enlace privado de la reserva.</p>
    </section>
  );
}
