import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import { authAPI } from '@/services/api';
import { navigateTo } from '@/navigation';
import type { ChargeCurrency } from '@/types/user';
import OwnerWhatsAppSettings from '@/pages/owner/OwnerWhatsAppSettings';
import OwnerPayoutSettings from '@/pages/owner/OwnerPayoutSettings';
import { toast } from 'sonner';

export default function AccountSettings() {
  const { user, updateProfile, logout } = useAuth();
  const [firstName, setFirstName] = useState(user?.firstName || '');
  const [lastName, setLastName] = useState(user?.lastName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [preferredCurrency, setPreferredCurrency] = useState<ChargeCurrency | ''>(user?.preferredCurrency ?? '');
  const [avatar, setAvatar] = useState<string | null | undefined>(undefined);
  const preview = avatar === undefined ? user?.avatar : avatar;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const profile = await authAPI.updateProfile({ firstName, lastName, phone, avatar, preferredCurrency: user?.role === 'owner' ? preferredCurrency || undefined : undefined });
      updateProfile(profile);
      toast.success('Perfil guardado');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el perfil');
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await authAPI.changePassword(currentPassword, newPassword);
      toast.success('Contraseña actualizada. Inicia sesión de nuevo.');
      logout();
      navigateTo('/login');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar la contraseña');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">Mi perfil</h1>
      {!user?.mustChangePassword && (
        <form onSubmit={saveProfile} className="space-y-4 rounded-xl border bg-white p-5">
          {preview && <img src={preview} alt="Foto de perfil" className="h-16 w-16 rounded-full object-cover" />}
          <label className="block text-sm">Foto de perfil
            <Input type="file" accept="image/png,image/jpeg,image/webp" onChange={event => {
              const file = event.target.files?.[0];
              if (!file) return;
              if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 256 * 1024) {
                toast.error('Selecciona una imagen PNG, JPG o WebP de hasta 256 KB');
                return;
              }
              const reader = new FileReader();
              reader.onload = () => setAvatar(String(reader.result));
              reader.onerror = () => toast.error('No se pudo leer la imagen');
              reader.readAsDataURL(file);
            }} />
          </label>
          {preview && <Button type="button" variant="outline" onClick={() => setAvatar(null)}>Quitar foto</Button>}
          <label className="block text-sm">Nombre<Input required maxLength={100} value={firstName} onChange={e => setFirstName(e.target.value)} /></label>
          <label className="block text-sm">Apellido<Input required maxLength={100} value={lastName} onChange={e => setLastName(e.target.value)} /></label>
          <label className="block text-sm">Correo<Input value={user?.email || ''} readOnly /></label>
          <label className="block text-sm">Teléfono<Input type="tel" maxLength={20} value={phone} onChange={e => setPhone(e.target.value)} /></label>
          {user?.role === 'owner' && (
            <label className="block space-y-1 text-sm">
              <span>Moneda predeterminada</span>
              <select className="block w-full rounded-md border bg-white p-2" value={preferredCurrency}
                onChange={event => setPreferredCurrency(event.target.value as ChargeCurrency | '')}>
                <option value="" disabled>Selecciona USD o CLP</option>
                <option value="USD">USD · Dólar estadounidense</option>
                <option value="CLP">CLP · Peso chileno</option>
              </select>
              <span className="block text-gray-600">Se propone al crear alojamientos y registrar reservas manuales.</span>
            </label>
          )}
          <Button disabled={busy}>Guardar perfil</Button>
        </form>
      )}
      {user?.role === 'owner' && !user.mustChangePassword && <><OwnerPayoutSettings /><OwnerWhatsAppSettings /></>}
      <form onSubmit={changePassword} className="space-y-4 rounded-xl border bg-white p-5">
        <h2 className="text-lg font-semibold">{user?.mustChangePassword ? 'Cambia tu contraseña temporal' : 'Cambiar contraseña'}</h2>
        <label className="block text-sm">Contraseña actual<Input type="password" autoComplete="current-password" required value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} /></label>
        <label className="block text-sm">Contraseña nueva<Input type="password" autoComplete="new-password" required minLength={12} maxLength={72} value={newPassword} onChange={e => setNewPassword(e.target.value)} /></label>
        <Button disabled={busy}>Actualizar contraseña</Button>
      </form>
    </div>
  );
}
