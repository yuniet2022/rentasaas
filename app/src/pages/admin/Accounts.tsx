import { useEffect, useState, type FormEvent } from 'react';
import { usersAPI } from '@/services/api';
import type { User } from '@/types/user';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

export default function Accounts() {
  const [users, setUsers] = useState<User[]>([]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    usersAPI.getAll().then(setUsers).catch(() => toast.error('No se pudieron cargar las cuentas'));
  }, []);

  async function createOwner(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const owner = await usersAPI.create({ firstName, lastName, email, password, role: 'owner' });
      setUsers(current => [owner, ...current]);
      setFirstName('');
      setLastName('');
      setEmail('');
      setPassword('');
      toast.success('Cuenta de dueño creada');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo crear la cuenta');
    } finally {
      setBusy(false);
    }
  }

  async function updateStatus(user: User) {
    const active = user.isActive === false;
    setBusy(true);
    try {
      const result = await usersAPI.setActive(user.id, active);
      setUsers(current => current.map(item => item.id === user.id ? { ...item, ...result } : item));
      toast.success(active ? 'Cuenta activada' : 'Cuenta desactivada');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar el estado');
    } finally {
      setBusy(false);
    }
  }

  async function remove(user: User) {
    if (!window.confirm(`¿Borrar la cuenta de ${user.email}? Se revocará el acceso y se conservarán las reservas asociadas.`)) return;
    setBusy(true);
    try {
      await usersAPI.remove(user.id);
      setUsers(current => current.filter(item => item.id !== user.id));
      toast.success('Cuenta borrada');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo borrar la cuenta');
    } finally {
      setBusy(false);
    }
  }

  function accountRow(user: User) {
    return (
      <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="font-medium">{user.firstName} {user.lastName}</p>
          <p className="text-sm text-gray-600">{user.email} · {{ admin: 'Administrador', owner: 'Dueño', client: 'Cliente', cleaner: 'Limpieza' }[user.role]}</p>
          <p className="text-sm">{user.approvalPending ? 'Pendiente de aprobación' : user.isActive === false ? 'Desactivada' : 'Activa'}</p>
        </div>
        {user.role !== 'admin' && (
          <div className="flex gap-2">
            <Button variant="outline" disabled={busy} onClick={() => void updateStatus(user)}>
              {user.approvalPending ? 'Aprobar y activar' : user.isActive === false ? 'Activar' : 'Desactivar'}
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void remove(user)}>Borrar</Button>
          </div>
        )}
      </li>
    );
  }

  const pending = users.filter(user => user.approvalPending);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Usuarios</h1>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Solicitudes pendientes ({pending.length})</h2>
        {pending.length ? <ul className="divide-y rounded-xl border bg-white">{pending.map(accountRow)}</ul>
          : <p className="text-sm text-gray-600">No hay solicitudes pendientes.</p>}
      </section>
      <form onSubmit={createOwner} className="max-w-xl space-y-4 rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Crear cuenta de dueño</h2>
        <label className="block text-sm">Nombre o empresa<Input required maxLength={100} value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
        <label className="block text-sm">Apellido o responsable<Input required maxLength={100} value={lastName} onChange={e => setLastName(e.target.value)} /></label>
        <label className="block text-sm">Correo<Input required type="email" maxLength={255} value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="block text-sm">Contraseña inicial<Input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <Button disabled={busy}>Crear dueño</Button>
      </form>
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Cuentas registradas</h2>
        <ul className="divide-y rounded-xl border bg-white">{users.filter(user => !user.approvalPending).map(accountRow)}</ul>
      </section>
    </div>
  );
}
