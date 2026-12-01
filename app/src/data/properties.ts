import type { Destination, Amenity } from '@/types/property';

export const amenities: Amenity[] = [
  { id: 'ac', label: 'Aire acondicionado', icon: 'Wind' },
  { id: 'kitchen', label: 'Cocina', icon: 'ChefHat' },
  { id: 'hot-tub', label: 'Bañera de hidromasaje', icon: 'Bath' },
  { id: 'pets', label: 'Mascotas permitidas', icon: 'PawPrint' },
  { id: 'crib', label: 'Cuna de viaje', icon: 'Baby' },
  { id: 'wifi', label: 'Wi-Fi gratis', icon: 'Wifi' },
  { id: 'parking', label: 'Estacionamiento', icon: 'Car' },
  { id: 'washer', label: 'Lavadora', icon: 'Droplets' },
  { id: 'beach', label: 'Frente a la playa', icon: 'Waves' },
  { id: 'fireplace', label: 'Chimenea', icon: 'Flame' },
];

export const destinations: Destination[] = [
  {
    id: 'santiago',
    name: 'Santiago',
    region: 'Región Metropolitana',
    description: 'Recorre el centro histórico y sube al cerro San Cristóbal para ver la ciudad y la cordillera.',
    image: '/chile/santiago.webp',
    alt: 'Santiago de Chile con la cordillera de los Andes nevada al fondo',
    author: 'Nbendersky',
    source: 'https://commons.wikimedia.org/wiki/File:Santiago_de_Chile_y_Los_Andes_nevado_desde_el_telef%C3%A9rico_del_Cerro_San_Crist%C3%B3bal.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  {
    id: 'valparaiso',
    name: 'Valparaíso',
    region: 'Región de Valparaíso',
    description: 'Pasea por los cerros Alegre y Concepción, entre murales, ascensores y miradores al puerto.',
    image: '/chile/valparaiso.webp',
    alt: 'Vista de los cerros y las casas de Valparaíso desde el cerro Alegre',
    author: 'Djknusper',
    source: 'https://commons.wikimedia.org/wiki/File:Valpara%C3%ADso_from_Cerro_Alegre.jpg',
    license: 'CC BY-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
  {
    id: 'atacama',
    name: 'San Pedro de Atacama',
    region: 'Región de Antofagasta',
    description: 'Visita el Valle de la Luna y contempla las formaciones de sal y roca del desierto.',
    image: '/chile/atacama.webp',
    alt: 'Formaciones rocosas del Valle de la Luna en el desierto de Atacama',
    author: 'Carlos Teixidor Cadenas',
    source: 'https://commons.wikimedia.org/wiki/File:El_Valle_de_la_Luna_(Chile).jpg',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  },
];
