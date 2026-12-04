import { useState, useEffect } from 'react';
import {
  CreditCard,
  Link,
  Shield,
  RefreshCw,
  CheckCircle,
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { settingsAPI } from '@/services/api';

interface Setting {
  id: number;
  key: string;
  value: string;
  category: string;
  isEncrypted: boolean;
  description: string;
}

const paymentGateways = [
  {
    id: 'stripe',
    name: 'Stripe · Visa y otras tarjetas',
    description: 'USD o CLP, según disponibilidad en la cuenta de Stripe.',
    instructions: 'Copia la clave pública, la secreta y el secreto del webhook de la misma cuenta y entorno.',
    url: 'https://dashboard.stripe.com/test/apikeys',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    description: 'USD.',
    instructions: 'Copia el Client ID y el secreto de una aplicación REST. El entorno inicial es Sandbox.',
    url: 'https://developer.paypal.com/dashboard/applications/sandbox',
  },
  {
    id: 'webpay',
    name: 'Transbank · Webpay Plus',
    description: 'CLP.',
    instructions: 'Usa WEBPAY_ENABLED=true para cargar el entorno de integración. Producción requiere el código de comercio y la clave de Transbank.',
    url: 'https://www.transbankdevelopers.cl/',
  },
];

export default function SettingsManagement() {
  const [settings, setSettings] = useState<Setting[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [gatewaySetup, setGatewaySetup] = useState<Awaited<ReturnType<typeof settingsAPI.getGatewaySetup>>>();
  const [gatewayStatus, setGatewayStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetchSettings();
    refreshGateways();
  }, []);

  const refreshGateways = async () => {
    setGatewayStatus('loading');
    try {
      setGatewaySetup(await settingsAPI.getGatewaySetup());
      setGatewayStatus('ready');
    } catch {
      setGatewayStatus('error');
    }
  };

  const fetchSettings = async () => {
    try {
      const data = await settingsAPI.getAll();
      setSettings(data);
    } catch (error) {
      toast.error('Error al cargar configuraciones');
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdateSetting = async (key: string, value: string, isEncrypted: boolean) => {
    try {
      await settingsAPI.update(key, value, isEncrypted);
      toast.success('Configuración guardada');
      fetchSettings();
    } catch (error) {
      toast.error('Error al guardar');
    }
  };

  const getSettingValue = (key: string) => {
    const setting = settings.find(s => s.key === key);
    return setting?.value || '';
  };

  const getSettingBool = (key: string) => {
    return getSettingValue(key) === 'true';
  };

  const toggleSetting = async (key: string) => {
    const currentValue = getSettingValue(key);
    const newValue = currentValue === 'true' ? 'false' : 'true';
    const setting = settings.find(s => s.key === key);
    await handleUpdateSetting(key, newValue, setting?.isEncrypted || false);
  };

  const updateTextSetting = async (key: string, value: string) => {
    const setting = settings.find(s => s.key === key);
    await handleUpdateSetting(key, value, setting?.isEncrypted || false);
  };

  const toggleShowSecret = (key: string) => {
    setShowSecrets(prev => ({ ...prev, [key]: !prev[key] }));
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <RefreshCw className="w-8 h-8 animate-spin text-teal-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Configuración</h1>
        <p className="text-gray-500">Gestiona las integraciones y pagos</p>
      </div>

      {/* Payment Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CreditCard className="w-5 h-5 text-teal-600" />
            Configuración de Pagos
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" onClick={refreshGateways} disabled={gatewayStatus === 'loading'}>
              Actualizar estado
            </Button>
            {gatewayStatus === 'error' && <span role="alert">No se pudo consultar el estado de las pasarelas.</span>}
            {gatewayStatus === 'ready' && gatewaySetup?.stripeGuestMode && (
              <Badge variant="secondary">Enlaces de reserva · Stripe {gatewaySetup.stripeGuestMode === 'live' ? 'producción' : 'pruebas'}</Badge>
            )}
            {gatewayStatus === 'ready' && !gatewaySetup?.paymentsEnabled && !gatewaySetup?.stripeGuestMode && <Badge variant="secondary">Cobros deshabilitados</Badge>}
          </div>
          <p className="text-sm text-gray-600">
            En DigitalOcean, agrega las credenciales en deploy/docker/.env y vuelve a crear el contenedor de la API.
          </p>
          <div className="grid gap-4 lg:grid-cols-3">
            {paymentGateways.map(gateway => {
              const setup = gatewayStatus === 'ready' ? gatewaySetup?.providers.find(item => item.id === gateway.id) : undefined;
              return (
                <div key={gateway.id} className="space-y-3 rounded-lg border p-4">
                  <h3 className="font-semibold">{gateway.name}</h3>
                  {setup && (
                    <Badge variant="secondary">
                      {setup.mode === 'test' ? 'Pruebas' : 'Producción'} · {setup.missing.length ? 'Configuración pendiente' : 'Configuración cargada'}
                    </Badge>
                  )}
                  <p className="text-sm">{gateway.description} {gateway.instructions}</p>
                  {!!setup?.missing.length && (
                    <ul className="list-inside list-disc break-words text-xs">
                      {setup.missing.map(key => <li key={key}><code>{key}</code></li>)}
                    </ul>
                  )}
                  <a className="text-sm font-medium text-teal-700 underline" href={gateway.url} target="_blank" rel="noreferrer">
                    Abrir portal del proveedor
                  </a>
                </div>
              );
            })}
            <div className="space-y-3 rounded-lg border p-4">
              <h3 className="font-semibold">Mercado Pago</h3>
              <Badge variant="secondary">Integración pendiente</Badge>
            </div>
          </div>

          {/* General Payment Settings */}
          <div className="border-t border-gray-100 pt-6">
            <h3 className="font-semibold text-gray-900 mb-4">Configuración General</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label className="text-sm font-medium">Moneda</Label>
                <Input
                  defaultValue={getSettingValue('payment_currency')}
                  onBlur={(e) => updateTextSetting('payment_currency', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-sm font-medium">Tasa de Impuestos (%)</Label>
                <Input
                  type="number"
                  defaultValue={getSettingValue('payment_tax_rate')}
                  onBlur={(e) => updateTextSetting('payment_tax_rate', e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Integration Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Link className="w-5 h-5 text-purple-600" />
            Integraciones
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Booking.com */}
          <div className="border-b border-gray-100 pb-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center">
                  <span className="text-white font-bold text-sm">B.</span>
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">Booking.com</h3>
                  <p className="text-sm text-gray-500">Sincroniza reservas de Booking.com</p>
                </div>
              </div>
              <Switch
                checked={getSettingBool('booking_com_enabled')}
                onCheckedChange={() => toggleSetting('booking_com_enabled')}
              />
            </div>

            {getSettingBool('booking_com_enabled') && (
              <div className="space-y-4 pl-4 border-l-2 border-blue-100">
                <div>
                  <Label className="text-sm font-medium">Property ID</Label>
                  <Input
                    defaultValue={getSettingValue('booking_com_property_id')}
                    onBlur={(e) => updateTextSetting('booking_com_property_id', e.target.value)}
                    placeholder="ID de tu propiedad en Booking.com"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label className="text-sm font-medium">API Key (encriptada)</Label>
                  <div className="flex gap-2 mt-1">
                    <Input
                      type={showSecrets['booking_com_api_key'] ? 'text' : 'password'}
                      defaultValue={getSettingValue('booking_com_api_key')}
                      onBlur={(e) => updateTextSetting('booking_com_api_key', e.target.value)}
                      placeholder="Tu API Key de Booking.com"
                      className="font-mono text-sm"
                    />
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => toggleShowSecret('booking_com_api_key')}
                    >
                      {showSecrets['booking_com_api_key'] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Airbnb */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-red-500 rounded-lg flex items-center justify-center">
                  <span className="text-white font-bold text-sm">A</span>
                </div>
                <div>
                  <h3 className="font-semibold text-gray-900">Airbnb</h3>
                  <p className="text-sm text-gray-500">Recibe reservas de Airbnb vía webhook</p>
                </div>
              </div>
              <Switch
                checked={getSettingBool('airbnb_enabled')}
                onCheckedChange={() => toggleSetting('airbnb_enabled')}
              />
            </div>

            {getSettingBool('airbnb_enabled') && (
              <div className="space-y-4 pl-4 border-l-2 border-red-100">
                <div>
                  <Label className="text-sm font-medium">Webhook URL</Label>
                  <div className="flex gap-2 mt-1">
                    <Input
                      value={`${window.location.origin}/api/webhooks/airbnb`}
                      readOnly
                      className="font-mono text-sm bg-gray-50"
                    />
                    <Button
                      variant="outline"
                      onClick={() => {
                        navigator.clipboard.writeText(`${window.location.origin}/api/webhooks/airbnb`);
                        toast.success('URL copiada');
                      }}
                    >
                      Copiar
                    </Button>
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Configura esta URL en tu cuenta de Airbnb o en Zapier/Make
                  </p>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Security Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-green-600" />
            Seguridad
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            <div className="flex items-center justify-between py-3 border-b border-gray-100">
              <div>
                <p className="font-medium text-gray-900">Rate Limiting</p>
                <p className="text-sm text-gray-500">Limitar requests por minuto para prevenir ataques</p>
              </div>
              <Switch
                checked={getSettingBool('security_rate_limit_enabled')}
                onCheckedChange={() => toggleSetting('security_rate_limit_enabled')}
              />
            </div>

            <div>
              <Label className="text-sm font-medium">Máximo de requests por minuto</Label>
              <Input
                type="number"
                defaultValue={getSettingValue('security_max_requests_per_minute')}
                onBlur={(e) => updateTextSetting('security_max_requests_per_minute', e.target.value)}
                className="mt-1 w-32"
              />
            </div>

            <div className="flex items-center gap-2 p-4 bg-green-50 rounded-lg">
              <Lock className="w-5 h-5 text-green-600" />
              <div>
                <p className="font-medium text-green-900">Encriptación activada</p>
                <p className="text-sm text-green-700">
                  Todas las claves API sensibles se almacenan encriptadas en la base de datos
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Status Summary */}
      <Card className="bg-gray-50">
        <CardContent className="p-6">
          <h3 className="font-semibold text-gray-900 mb-4">Estado del Sistema</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-center gap-2">
              {getSettingBool('booking_com_enabled') ? (
                <CheckCircle className="w-5 h-5 text-green-500" />
              ) : (
                <AlertCircle className="w-5 h-5 text-gray-400" />
              )}
              <span className="text-sm">Booking.com</span>
            </div>
            <div className="flex items-center gap-2">
              {getSettingBool('airbnb_enabled') ? (
                <CheckCircle className="w-5 h-5 text-green-500" />
              ) : (
                <AlertCircle className="w-5 h-5 text-gray-400" />
              )}
              <span className="text-sm">Airbnb</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
