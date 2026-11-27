import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function BookingComIntegration() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reservas de Booking.com</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-gray-600">La importación automática de Booking.com aún no está configurada.</p>
      </CardContent>
    </Card>
  );
}
