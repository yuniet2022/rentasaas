import { ArrowRight, MapPin } from 'lucide-react';
import { destinations } from '@/data/properties';

export default function Destinations({ onSelect }: { onSelect: (destination: string) => void }) {
  return (
    <section id="destinations" className="scroll-mt-20 bg-gray-50 py-16 sm:py-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="text-3xl font-bold text-gray-900 sm:text-5xl">Destinos en Chile</h2>
        <div className="mt-8 grid gap-6 md:grid-cols-3">
          {destinations.map(destination => (
            <article key={destination.id} id={`destino-${destination.id}`}
              className="scroll-mt-24 overflow-hidden rounded-2xl border bg-white">
              <img src={destination.image} alt={destination.alt} loading="lazy" decoding="async"
                className="aspect-[4/3] w-full object-cover" />
              <div className="p-5">
                <p className="flex items-center gap-1.5 text-sm text-gray-600">
                  <MapPin className="h-4 w-4" aria-hidden="true" />{destination.region}
                </p>
                <h3 className="mt-2 text-xl font-bold text-gray-900">{destination.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-600">{destination.description}</p>
                <button type="button" onClick={() => onSelect(destination.name)}
                  className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:underline">
                  Ver alojamientos <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
        <details className="mt-6 text-xs text-gray-600">
          <summary className="cursor-pointer">Créditos de las fotografías</summary>
          <ul className="mt-2 space-y-1">
            {destinations.map(destination => (
              <li key={destination.id}>
                {destination.name} · {destination.author} · <a className="underline" href={destination.source}>Wikimedia Commons</a>
                {' · '}<a className="underline" href={destination.licenseUrl}>{destination.license}</a>
                {' · Imagen redimensionada y convertida a WebP'}
              </li>
            ))}
          </ul>
        </details>
      </div>
    </section>
  );
}
