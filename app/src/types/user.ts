export type UserRole = 'admin' | 'cleaner' | 'client' | 'owner';

export interface User {
  id: string;
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  phone?: string;
  role: UserRole;
  avatar?: string | null;
  preferredCurrency?: ChargeCurrency | null;
  mustChangePassword?: boolean;
  isActive?: boolean;
  approvalPending?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Cleaner {
  id: string;
  userId: string;
  assignedProperties: string[];
  schedule: CleanerSchedule[];
  isActive: boolean;
}

export interface CleanerSchedule {
  propertyId: string;
  date: string;
  status: 'pending' | 'completed' | 'cancelled';
  notes?: string;
}

export const paymentStatusLabels: Record<string, string> = {
  unpaid: 'Sin pago registrado',
  pending: 'Pendiente de confirmación',
  completed: 'Pago registrado',
  failed: 'Rechazado',
  refunded: 'Reembolsado',
  cancelled: 'Cancelado',
};

export type ChargeCurrency = 'USD' | 'CLP';
export type PaymentCollector = 'lodging' | 'booking' | 'unknown';

export function formatChargeAmount(amount: number | string, currency: ChargeCurrency) {
  return new Intl.NumberFormat('es-CL', { style: 'currency', currency, currencyDisplay: 'code' }).format(Number(amount));
}

export interface BookingInput {
  propertyId: number | string;
  checkIn: string;
  checkOut: string;
  guests: number;
  totalPrice?: number;
  chargeCurrency?: ChargeCurrency;
  paymentCollector?: PaymentCollector;
  guestName: string;
  guestEmail?: string;
  guestPhone?: string;
  whatsappOptIn?: boolean;
  specialRequests?: string;
  source?: 'direct' | 'booking';
  externalId?: string;
  manual?: boolean;
}

export const stripeTestLabels = {
  pending: 'Verificación pendiente',
  expired: 'Sesión vencida',
  paid: 'Pago de prueba confirmado',
};

export type StripeTestStatus = keyof typeof stripeTestLabels;

export type BookingWhatsAppStatus = 'pending' | 'sending' | 'accepted' | 'failed' | 'unknown';

export const externalPaymentNames = { paypal: 'PayPal', mercadopago: 'Mercado Pago', webpay: 'Transbank Webpay.cl' };
export type ExternalPaymentProvider = keyof typeof externalPaymentNames;
export interface ExternalPaymentLink {
  provider: ExternalPaymentProvider;
  url: string;
}

export interface Booking {
  id: string;
  propertyId: string | number;
  propertyTitle?: string;
  clientId: string | number;
  checkIn: string;
  checkOut: string;
  guests: number;
  totalPrice: number;
  chargeCurrency?: ChargeCurrency | null;
  paymentCollector?: PaymentCollector | null;
  status: 'confirmed' | 'pending' | 'cancelled' | 'completed';
  source: 'direct' | 'booking' | 'airbnb' | 'vrbo';
  externalId?: string;
  paymentStatus?: string;
  whatsappStatus?: BookingWhatsAppStatus | null;
  stripeTestStatus?: StripeTestStatus | null;
  externalPaymentLinks?: ExternalPaymentLink[];
  whatsappConfigured?: boolean;
  canSendWhatsApp?: boolean;
  confirmedPayments?: { id: number; amount: number | string; currency: string | null; paidAt: string | null }[];
  guestName: string;
  guestEmail: string;
  guestPhone?: string;
  specialRequests?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Property {
  id: string;
  title: string;
  description: string;
  location: string;
  address: string;
  category: string;
  rating: number;
  guests: number;
  bedrooms: number;
  bathrooms: number;
  pricePerNight: number;
  rateCurrency?: ChargeCurrency | null;
  images: string[];
  amenities: string[];
  featured: boolean;
  isActive: boolean;
  ownerId?: number | null;
  assignedCleaners?: string[];
  bookingIds?: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface DashboardStats {
  totalProperties: number;
  totalBookings: number;
  totalRevenue: number;
  occupancyRate: number;
  upcomingCheckIns: number;
  upcomingCheckOuts: number;
  pendingCleanings: number;
}

export interface BookingComReservation {
  id: string;
  propertyName: string;
  guestName: string;
  guestEmail: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  totalAmount: number;
  currency: string;
  status: string;
  bookedDate: string;
}

export interface Expense {
  id: string;
  propertyId: string;
  category: 'cleaning' | 'maintenance' | 'supplies' | 'utilities' | 'other';
  description: string;
  amount: number;
  date: string;
  receiptUrl?: string;
  createdAt: string;
}

export interface OwnerStats {
  totalProperties: number;
  totalBookedDays: number;
  monthlyRevenue: number;
  monthlyExpenses: number;
  netIncome: number;
  occupancyRate: number;
}

export interface Supply {
  id: string;
  propertyId: string | number;
  propertyTitle?: string;
  propertyLocation?: string;
  name: string;
  category: string;
  description?: string;
  unitCost: number;
  quantity: number;
  unit: string;
  supplier?: string;
  purchaseDate?: string;
  isRecurring: boolean;
  frequency?: string;
  createdAt: string;
  updatedAt?: string;
}
