import { useState } from 'react';
import { Eye, EyeOff, Mail, Lock, User, Phone, Mountain, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { authAPI } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { navigateTo } from '@/navigation';

export default function Register() {
  const { register } = useAuth();
  const [role, setRole] = useState(window.location.pathname === '/register/owner' ? 'owner' : 'client');
  const [submitted, setSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (formData.password !== formData.confirmPassword) {
      toast.error('Las contraseñas no coinciden');
      return;
    }

    setIsLoading(true);

    try {
      const account = {
        firstName: formData.firstName,
        lastName: formData.lastName,
        email: formData.email,
        phone: formData.phone,
        password: formData.password,
      };
      if (role === 'owner') {
        await authAPI.requestOwner(account);
        setSubmitted(true);
        return;
      }
      const success = await register(account);

      if (success) {
        toast.success('¡Cuenta creada exitosamente!');
        navigateTo('/dashboard');
      } else {
        toast.error('El email ya está registrado');
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Error al crear la cuenta');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-teal-900 via-cyan-900 to-blue-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Back Button */}
        <button
          onClick={() => navigateTo('/login')}
          className="flex items-center gap-2 text-gray-400 hover:text-white mb-6 transition-colors"
        >
          <ArrowLeft className="w-5 h-5" />
          Volver al login
        </button>

        {/* Logo */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-white/10 backdrop-blur-sm mb-4">
            <Mountain className="w-8 h-8 text-teal-400" />
          </div>
          <h1 className="text-2xl font-bold text-white">
            LIFTY<span className="text-teal-400">LIFE</span>
          </h1>
          <p className="text-gray-400 mt-2">{role === 'owner' ? 'Solicita tu cuenta de dueño' : 'Crea tu cuenta de cliente'}</p>
        </div>

        {/* Register Form */}
        <div className="bg-white/10 backdrop-blur-lg rounded-3xl p-8 border border-white/10">
          {submitted ? (
            <div role="status" className="space-y-3 text-white">
              <h2 className="text-xl font-semibold">Solicitud enviada</h2>
              <p className="text-gray-300">Tu cuenta está pendiente. Podrás iniciar sesión cuando el administrador la active.</p>
            </div>
          ) : <form onSubmit={handleSubmit} className="space-y-5">
            <fieldset className="space-y-2 text-gray-200" disabled={isLoading}>
              <legend className="mb-2 text-sm font-medium">Tipo de cuenta</legend>
              <label className="flex items-center gap-2"><input type="radio" name="account-role" checked={role === 'client'} onChange={() => setRole('client')} /> Cliente · Reservar una estadía</label>
              <label className="flex items-center gap-2"><input type="radio" name="account-role" checked={role === 'owner'} onChange={() => setRole('owner')} /> Dueño · Gestionar mis activos</label>
            </fieldset>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-gray-300 text-sm mb-2">{role === 'owner' ? 'Nombre o empresa' : 'Nombre'}</label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                  <Input
                    placeholder="Juan"
                    value={formData.firstName}
                    onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                    className="pl-10 bg-white/10 border-white/20 text-white placeholder:text-gray-500 focus:border-teal-400 focus:ring-teal-400/20 h-12"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-gray-300 text-sm mb-2">{role === 'owner' ? 'Apellido o responsable' : 'Apellido'}</label>
                <Input
                  placeholder="Pérez"
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                  className="bg-white/10 border-white/20 text-white placeholder:text-gray-500 focus:border-teal-400 focus:ring-teal-400/20 h-12"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-300 text-sm mb-2">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <Input
                  type="email"
                  placeholder="tu@email.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  className="pl-10 bg-white/10 border-white/20 text-white placeholder:text-gray-500 focus:border-teal-400 focus:ring-teal-400/20 h-12"
                  required
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-300 text-sm mb-2">Teléfono</label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <Input
                  type="tel"
                  placeholder="+1 (604) 123-4567"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="pl-10 bg-white/10 border-white/20 text-white placeholder:text-gray-500 focus:border-teal-400 focus:ring-teal-400/20 h-12"
                />
              </div>
            </div>

            <div>
              <label className="block text-gray-300 text-sm mb-2">Contraseña</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  className="pl-10 pr-10 bg-white/10 border-white/20 text-white placeholder:text-gray-500 focus:border-teal-400 focus:ring-teal-400/20 h-12"
                  required
                  minLength={role === 'owner' ? 12 : 8}
                  maxLength={72}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-gray-300 text-sm mb-2">Confirmar contraseña</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
                <Input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  value={formData.confirmPassword}
                  onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  className="pl-10 bg-white/10 border-white/20 text-white placeholder:text-gray-500 focus:border-teal-400 focus:ring-teal-400/20 h-12"
                  required
                />
              </div>
            </div>

            <Button
              type="submit"
              disabled={isLoading}
              className="w-full bg-gradient-to-r from-teal-500 to-cyan-500 hover:from-teal-600 hover:to-cyan-600 text-white h-12 btn-shine"
            >
              {isLoading ? 'Enviando…' : role === 'owner' ? 'Solicitar cuenta de dueño' : 'Crear cuenta de cliente'}
            </Button>
          </form>}

          <div className="mt-6 pt-6 border-t border-white/10 text-center">
            <p className="text-gray-400 text-sm">
              ¿Ya tienes cuenta?{' '}
              <button
                onClick={() => navigateTo('/login')}
                className="text-teal-400 hover:text-teal-300 font-medium"
              >
                Inicia sesión
              </button>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
