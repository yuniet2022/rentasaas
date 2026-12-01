export interface Property {
  id: string;
  title: string;
  location: string;
  category: string;
  rating: number;
  guests: number;
  bedrooms: number;
  bathrooms: number;
  pricePerNight: number;
  images: string[];
  amenities: string[];
  featured?: boolean;
}

export interface Amenity {
  id: string;
  label: string;
  icon: string;
}

export interface Destination {
  id: string;
  name: string;
  region: string;
  description: string;
  image: string;
  alt: string;
  author: string;
  source: string;
  license: string;
  licenseUrl: string;
}
