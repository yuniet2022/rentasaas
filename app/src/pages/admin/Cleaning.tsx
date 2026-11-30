import { useEffect, useState } from 'react';
import { usersAPI } from '@/services/api';
import type { User } from '@/types/user';

export default function CleaningManagement() {
  const [cleaners, setCleaners] = useState<User[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    usersAPI.getAll().then((users: User[]) => {
      if (active) setCleaners(users.filter(user => user.role === 'cleaner'));
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Personal de limpieza</h1>
      {failed && <p role="alert">No se pudo cargar el personal de limpieza.</p>}
      {!failed && cleaners === null && <p role="status">Cargando personal…</p>}
      {cleaners?.length === 0 && <p>Aún no hay cuentas de limpieza.</p>}
      {cleaners?.map(cleaner => (
        <div key={cleaner.id} className="rounded-xl border bg-white p-4">
          <p className="font-medium">{cleaner.firstName} {cleaner.lastName}</p>
          <p className="text-sm text-gray-600">{cleaner.email}</p>
        </div>
      ))}
    </div>
  );
}
