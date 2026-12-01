import { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { navigateTo } from '@/navigation';
import { configAPI, bookingsAPI } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { toast } from 'sonner';
import {
  Calendar,
  Users,
  Home,
  ArrowLeft,
  Loader2,
} from 'lucide-react';

interface PaymentConfig {
  whatsapp_booking_enabled?: boolean;
}

interface CheckoutData {
  propertyId: number;
  propertyTitle: string;
  propertyImage: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

export default function Checkout() {
  const { isAuthenticated, user } = useAuth();
  const [config, setConfig] = useState<PaymentConfig>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [checkoutData, setCheckoutData] = useState<CheckoutData | null>(null);
  
  // Guest info
  const [whatsappOptIn, setWhatsAppOptIn] = useState(false);
  const [guestInfo, setGuestInfo] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    specialRequests: '',
  });

  useEffect(() => {
    if (!isAuthenticated) {
      navigateTo('/login');
      return;
    }

    // Load checkout data from session storage
    const savedCheckout = sessionStorage.getItem('checkoutData');
    if (!savedCheckout) {
      toast.error('No hay datos de reserva');
      navigateTo('/');
      return;
    }

    const data = JSON.parse(savedCheckout);
    setCheckoutData(data);
    
    // Pre-fill user data if available
    if (user) {
      setGuestInfo(prev => ({
        ...prev,
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        email: user.email || '',
        phone: user.phone || '',
      }));
    }

    loadPaymentConfig();
  }, [isAuthenticated, user]);

  const loadPaymentConfig = async () => {
    try {
      const data = await configAPI.getPaymentConfig();
      setConfig(data);
    } catch (error) {
      console.error('Error loading payment config:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateBooking = async () => {
    if (!checkoutData) return null;

    try {
      const booking = await bookingsAPI.create({
        propertyId: checkoutData.propertyId,
        checkIn: checkoutData.checkIn,
        checkOut: checkoutData.checkOut,
        guests: checkoutData.guests,
        guestName: `${guestInfo.firstName} ${guestInfo.lastName}`,
        guestEmail: guestInfo.email,
        guestPhone: guestInfo.phone,
        whatsappOptIn: config.whatsapp_booking_enabled && whatsappOptIn,
        specialRequests: guestInfo.specialRequests,
      });

      return booking;
    } catch (error) {
      toast.error('Error al crear la reserva');
      return null;
    }
  };

  const handleReservation = async () => {
    if (!guestInfo.firstName.trim() || !guestInfo.lastName.trim() || !guestInfo.email.trim()) {
      toast.error('Completa el nombre, apellido y correo');
      return;
    }

    setIsProcessing(true);
    try {
      const booking = await handleCreateBooking();
      if (booking) {
        toast.success('Solicitud de reserva enviada');
        sessionStorage.removeItem('checkoutData');
        navigateTo('/dashboard/my-bookings');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-teal-600" />
      </div>
    );
  }

  if (!checkoutData) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8">
      <div className="max-w-6xl mx-auto px-4">
        {/* Header */}
        <button
          onClick={() => window.history.back()}
          className="flex items-center gap-2 text-gray-600 hover:text-gray-900 mb-6"
        >
          <ArrowLeft className="w-5 h-5" />
          Volver
        </button>

        <h1 className="text-3xl font-bold text-gray-900 mb-8">Finalizar Reserva</h1>

        <div className="grid lg:grid-cols-3 gap-8">
          {/* Left Column - Forms */}
          <div className="lg:col-span-2 space-y-6">
            {/* Guest Information */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="w-5 h-5 text-teal-600" />
                  Información del Huésped
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label>Nombre *</Label>
                    <Input
                      value={guestInfo.firstName}
                      onChange={(e) => setGuestInfo({ ...guestInfo, firstName: e.target.value })}
                      placeholder="Juan"
                    />
                  </div>
                  <div>
                    <Label>Apellido *</Label>
                    <Input
                      value={guestInfo.lastName}
                      onChange={(e) => setGuestInfo({ ...guestInfo, lastName: e.target.value })}
                      placeholder="Pérez"
                    />
                  </div>
                </div>
                <div>
                  <Label>Email *</Label>
                  <Input
                    type="email"
                    value={guestInfo.email}
                    onChange={(e) => setGuestInfo({ ...guestInfo, email: e.target.value })}
                    placeholder="juan@ejemplo.com"
                  />
                </div>
                <div>
                  <Label>Teléfono</Label>
                  <Input
                    value={guestInfo.phone}
                    onChange={(e) => setGuestInfo({ ...guestInfo, phone: e.target.value })}
                    placeholder="+1 (604) 123-4567"
                  />
                </div>
                {config.whatsapp_booking_enabled && (
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      className="mt-1"
                      type="checkbox"
                      checked={whatsappOptIn}
                      onChange={(event) => setWhatsAppOptIn(event.target.checked)}
                    />
                    Quiero recibir el enlace de mi reserva por WhatsApp en este número.
                  </label>
                )}
                <div>
                  <Label>Solicitudes Especiales</Label>
                  <textarea
                    value={guestInfo.specialRequests}
                    onChange={(e) => setGuestInfo({ ...guestInfo, specialRequests: e.target.value })}
                    placeholder="Alguna solicitud especial para tu estadía..."
                    className="w-full px-3 py-2 border rounded-md min-h-[100px]"
                  />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="space-y-3 p-6">
                <p>El alojamiento recibirá tu solicitud. El pago en línea todavía no está habilitado.</p>
                <Button onClick={() => void handleReservation()} disabled={isProcessing}>
                  {isProcessing ? 'Enviando…' : 'Solicitar reserva'}
                </Button>
              </CardContent>
            </Card>
          </div>

          {/* Right Column - Summary */}
          <div>
            <Card className="sticky top-6">
              <CardHeader>
                <CardTitle>Resumen de la Reserva</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Property Info */}
                <div className="flex gap-4">
                  <img
                    src={checkoutData.propertyImage}
                    alt={checkoutData.propertyTitle}
                    className="w-24 h-24 rounded-lg object-cover"
                  />
                  <div>
                    <h3 className="font-semibold">{checkoutData.propertyTitle}</h3>
                    <div className="flex items-center gap-2 text-sm text-gray-500 mt-1">
                      <Home className="w-4 h-4" />
                      <span>Alojamiento completo</span>
                    </div>
                  </div>
                </div>

                {/* Dates */}
                <div className="border-t border-gray-100 pt-4">
                  <div className="flex items-center gap-2 text-sm">
                    <Calendar className="w-4 h-4 text-gray-400" />
                    <span>
                      {new Date(checkoutData.checkIn).toLocaleDateString('es-ES')} - {' '}
                      {new Date(checkoutData.checkOut).toLocaleDateString('es-ES')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-sm mt-2">
                    <Users className="w-4 h-4 text-gray-400" />
                    <span>{checkoutData.guests} huéspedes</span>
                  </div>
                </div>

              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
