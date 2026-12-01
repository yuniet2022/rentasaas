import { useData } from '@/contexts/DataContext';
import { Button } from '@/components/ui/button';

export function OwnerIncome() {
  const { bookings, bookingsStatus, fetchBookings } = useData();
  const paidBookings = bookings.flatMap(booking =>
    (booking.confirmedPayments ?? []).map(payment => ({ booking, payment })));
  const totals = new Map<string, number>();
  for (const { payment } of paidBookings) {
    if (payment.currency) totals.set(payment.currency, (totals.get(payment.currency) ?? 0) + Math.round(Number(payment.amount) * 100));
  }

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Ingresos</h1>
      {bookingsStatus === 'loading' && <p role="status">Cargando cobros…</p>}
      {bookingsStatus === 'error' && <div role="alert"><p>No se pudieron cargar los cobros.</p><Button variant="outline" onClick={() => void fetchBookings()}>Reintentar</Button></div>}
      {bookingsStatus === 'ready' && (paidBookings.length === 0 ? <p>Todavía no hay cobros confirmados.</p> : (
        <>
          {totals.size > 0 && <h2 className="font-semibold">Cobros confirmados por moneda</h2>}
          <ul className="flex flex-wrap gap-3">
            {[...totals].map(([currency, amount]) => (
              <li key={currency} className="rounded-lg border bg-white p-4">{(amount / 100).toLocaleString('es-CL', { maximumFractionDigits: 2 })} {currency}</li>
            ))}
          </ul>
          {paidBookings.map(({ booking, payment }) => (
            <article key={payment.id} className="flex flex-wrap justify-between gap-2 rounded-lg border bg-white p-4">
              <div>
                <h3 className="font-semibold">{booking.propertyTitle || 'Alojamiento'}</h3>
                <p className="text-sm text-gray-600">{booking.guestName}{payment.paidAt ? ` · ${new Date(payment.paidAt).toLocaleDateString('es-CL')}` : ''}</p>
              </div>
              <p>{Number(payment.amount).toLocaleString('es-CL', { maximumFractionDigits: 2 })} {payment.currency ?? 'sin moneda registrada'}</p>
            </article>
          ))}
        </>
      ))}
    </section>
  );
}

export function OwnerExpenses() {
  const { supplies, suppliesStatus, fetchSupplies } = useData();

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">Gastos</h1>
      {suppliesStatus === 'loading' && <p role="status">Cargando gastos…</p>}
      {suppliesStatus === 'error' && <div role="alert"><p>No se pudieron cargar los gastos.</p><Button variant="outline" onClick={() => void fetchSupplies()}>Reintentar</Button></div>}
      {suppliesStatus === 'ready' && (supplies.length === 0 ? <p>Todavía no hay gastos de insumos registrados.</p> : (
        <>
          <h2 className="font-semibold">Insumos registrados</h2>
          {supplies.map(supply => (
            <article key={supply.id} className="flex flex-wrap justify-between gap-2 rounded-lg border bg-white p-4">
              <div>
                <h3 className="font-semibold">{supply.name}</h3>
                <p className="text-sm text-gray-600">{supply.propertyTitle || 'Alojamiento'} · {supply.category} · {supply.quantity} {supply.unit}{supply.supplier ? ` · ${supply.supplier}` : ''}</p>
                {supply.isRecurring && <p className="text-sm text-gray-600">{supply.frequency || 'Recurrente'}</p>}
              </div>
              <p>{(Number(supply.unitCost) * supply.quantity).toLocaleString('es-CL', { maximumFractionDigits: 2 })} <span className="text-sm text-gray-600">sin moneda registrada</span></p>
            </article>
          ))}
        </>
      ))}
    </section>
  );
}
