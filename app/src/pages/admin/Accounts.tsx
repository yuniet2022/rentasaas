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

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Usuarios</h1>
      <form onSubmit={createOwner} className="max-w-xl space-y-4 rounded-xl border bg-white p-5">
        <h2 className="font-semibold">Crear cuenta de dueño</h2>
        <label className="block text-sm">Nombre o empresa<Input required maxLength={100} value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
        <label className="block text-sm">Apellido o responsable<Input required maxLength={100} value={lastName} onChange={e => setLastName(e.target.value)} /></label>
        <label className="block text-sm">Correo<Input required type="email" maxLength={255} value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="block text-sm">Contraseña inicial<Input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <Button disabled={busy}>Crear dueño</Button>
      </form>
      <ul className="divide-y rounded-xl border bg-white">
        {users.map(user => (
          <li key={user.id} className="p-4">
            <p className="font-medium">{user.firstName} {user.lastName}</p>
            <p className="text-sm text-gray-600">{user.email} · {{ admin: 'Administrador', owner: 'Dueño', client: 'Cliente', cleaner: 'Limpieza' }[user.role]}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
