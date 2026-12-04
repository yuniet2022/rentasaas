import { useEffect, useState, type FormEvent } from 'react';
import { authAPI, type OwnerWhatsAppAccount } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export default function OwnerWhatsAppSettings() {
  const [account, setAccount] = useState<OwnerWhatsAppAccount | null>(null);
  const [available, setAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    authAPI.getWhatsAppConnection().then(result => {
      setAccount(result.account);
      setAvailable(result.available);
    }).catch(() => setError('No se pudo consultar la conexión. Recarga la página para intentarlo de nuevo.'))
      .finally(() => setLoading(false));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await authAPI.saveWhatsAppConnection({
        phoneNumberId: value('phoneNumberId'), accessToken: value('accessToken'),
        templateName: value('templateName'), language: value('language'),
      });
      setAccount(result.account);
      setEditing(false);
      setMessage('Número conectado.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo conectar WhatsApp');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border bg-white p-5" aria-labelledby="owner-whatsapp">
      <h2 id="owner-whatsapp" className="text-lg font-semibold">WhatsApp Business</h2>
      {loading ? <p role="status">Consultando conexión…</p> : available ? (
        <p>{account ? `Número conectado · ${account.displayPhone}` : 'Conecta el número que enviará los mensajes de tus reservas.'}</p>
      ) : !error && <p>La plataforma aún no ha habilitado la conexión con WhatsApp.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {message && <p role="status">{message}</p>}
      {available && !editing && <Button variant="outline" onClick={() => setEditing(true)}>{account ? 'Cambiar conexión' : 'Conectar número'}</Button>}
      {available && editing && (
        <form onSubmit={save} className="space-y-3">
          <p className="text-sm">Usa una plantilla aprobada con huésped, alojamiento, entrada y salida, y un botón con el enlace de la reserva.</p>
          <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="text-sm text-teal-700 underline">Abrir configuración de Meta</a>
          <label className="block text-sm">ID del número emisor<Input name="phoneNumberId" defaultValue={account?.phoneNumberId} inputMode="numeric" maxLength={30} required /></label>
          <label className="block text-sm">Token de acceso de WhatsApp<Input name="accessToken" type="password" autoComplete="off" maxLength={4096} required /></label>
          <label className="block text-sm">Nombre de la plantilla<Input name="templateName" defaultValue={account?.templateName} maxLength={100} required /></label>
          <label className="block text-sm">Código de idioma<Input name="language" defaultValue={account?.language || 'es'} maxLength={10} required /></label>
          <div className="flex gap-2">
            <Button disabled={busy}>{busy ? 'Verificando…' : 'Verificar y guardar'}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEditing(false)}>Cancelar</Button>
          </div>
        </form>
      )}
    </section>
  );
}
