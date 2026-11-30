import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { teamAPI, type TeamCleaner } from '@/services/api';
import { useData } from '@/contexts/DataContext';
import { toast } from 'sonner';

export default function OwnerTeam() {
  const { managedProperties } = useData();
  const [team, setTeam] = useState<TeamCleaner[]>([]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [propertyIds, setPropertyIds] = useState<number[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    teamAPI.list().then(items => { if (active) setTeam(items); })
      .catch(() => { if (active) toast.error('No se pudo cargar el equipo'); });
    return () => { active = false; };
  }, []);

  function reset() {
    setEditing(null);
    setFirstName('');
    setLastName('');
    setEmail('');
    setPropertyIds([]);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setTemporaryPassword('');
    try {
      if (editing === null) {
        const result = await teamAPI.create({ firstName, lastName, email, propertyIds });
        setTemporaryPassword(result.temporaryPassword);
      } else {
        await teamAPI.assign(editing, propertyIds);
      }
      setTeam(await teamAPI.list());
      reset();
      toast.success(editing === null ? 'Cuenta de limpieza creada' : 'Asignaciones guardadas');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword(id: number) {
    setBusy(true);
    setTemporaryPassword('');
    try {
      const result = await teamAPI.resetPassword(id);
      setTemporaryPassword(result.temporaryPassword);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo restablecer la contraseña');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <h1 className="text-2xl font-bold">Equipo de limpieza</h1>
      <form onSubmit={save} className="space-y-4 rounded-xl border bg-white p-5">
        <h2 className="font-semibold">{editing === null ? 'Crear cuenta de limpieza' : 'Editar asignaciones'}</h2>
        {editing === null && (
          <>
            <label className="block text-sm">Nombre<Input required maxLength={100} value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
            <label className="block text-sm">Apellido<Input required maxLength={100} value={lastName} onChange={e => setLastName(e.target.value)} /></label>
            <label className="block text-sm">Correo<Input required type="email" maxLength={255} value={email} onChange={e => setEmail(e.target.value)} /></label>
          </>
        )}
        <fieldset className="space-y-2">
          <legend className="font-medium">Activos asignados</legend>
          {managedProperties.length === 0 && <p className="text-sm text-gray-600">Aún no tienes activos asignados.</p>}
          {managedProperties.map(property => (
            <label key={property.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={propertyIds.includes(Number(property.id))}
                onChange={e => {
                  const id = Number(property.id);
                  setPropertyIds(previous => e.target.checked ? [...previous, id] : previous.filter(item => item !== id));
                }} />
              {property.title}
            </label>
          ))}
        </fieldset>
        <div className="flex gap-2">
          <Button disabled={busy}>{editing === null ? 'Crear cuenta' : 'Guardar asignaciones'}</Button>
          {editing !== null && <Button disabled={busy} type="button" variant="outline" onClick={reset}>Cancelar</Button>}
        </div>
      </form>
      {temporaryPassword && (
        <div className="rounded-xl border bg-white p-5" role="status">
          <p>Contraseña temporal, válida durante 48 horas. Compártela en privado.</p>
          <code className="break-all">{temporaryPassword}</code>
          <div className="mt-2"><Button variant="outline" onClick={() => setTemporaryPassword('')}>Ocultar</Button></div>
        </div>
      )}
      {team.map(member => (
        <div className="flex items-center justify-between gap-3 rounded-xl border bg-white p-4" key={member.id}>
          <div><p className="font-medium">{member.firstName} {member.lastName}</p><p className="text-sm text-gray-600">{member.email} · {member.propertyIds.length} activos</p></div>
          <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy} onClick={() => {
            setEditing(member.id);
            setPropertyIds(member.propertyIds);
          }}>Asignar activos</Button>
          <Button variant="outline" disabled={busy} onClick={() => {
            if (window.confirm('¿Generar una contraseña temporal nueva para esta cuenta?')) void resetPassword(member.id);
          }}>Nueva contraseña</Button>
          </div>
        </div>
      ))}
    </div>
  );
}
