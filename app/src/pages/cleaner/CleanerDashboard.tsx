import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function CleanerDashboard() {
  const { user } = useAuth();
  const { managedProperties, bookings } = useData();

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">¡Hola, {user?.firstName}!</h1>
      <h2 className="text-lg font-semibold">Activos asignados</h2>
      {managedProperties.length === 0 && <p className="text-gray-600">Todavía no tienes activos asignados.</p>}
      {managedProperties.map(property => (
        <Card key={property.id}>
          <CardHeader><CardTitle>{property.title}</CardTitle></CardHeader>
          <CardContent>
            <p>{property.address || property.location}</p>
            <ul className="mt-3 space-y-1">
              {bookings.filter(booking => String(booking.propertyId) === String(property.id) &&
                booking.status === 'confirmed' && new Date(booking.checkOut) >= new Date()).map(booking => (
                <li key={booking.id}>Salida prevista el {String(booking.checkOut).slice(0, 10).split('-').reverse().join('/')}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
