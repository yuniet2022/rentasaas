import { Mail, MapPin, Phone } from 'lucide-react';

interface ContactProps {
  email: string;
  phone: string;
  location: string;
}

export default function Contact({ email, phone, location }: ContactProps) {
  return (
    <section id="contact" className="scroll-mt-20 bg-gray-900 py-16 text-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="text-3xl font-bold">Contacto</h2>
        <div className="mt-5 flex flex-wrap gap-x-8 gap-y-4 text-gray-200">
          {email && <a className="inline-flex items-center gap-2 hover:underline" href={`mailto:${email}`}><Mail className="h-5 w-5" />{email}</a>}
          {phone && <a className="inline-flex items-center gap-2 hover:underline" href={`tel:${phone}`}><Phone className="h-5 w-5" />{phone}</a>}
          {location && <p className="inline-flex items-center gap-2"><MapPin className="h-5 w-5" />{location}</p>}
        </div>
      </div>
    </section>
  );
}
