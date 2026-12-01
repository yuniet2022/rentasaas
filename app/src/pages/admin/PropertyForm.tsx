import { useState, useEffect } from 'react';
import { ArrowLeft, X, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ChargeCurrency, User } from '@/types/user';
import { usersAPI } from '@/services/api';
import { useAuth } from '@/contexts/AuthContext';
import { useData } from '@/contexts/DataContext';
import { navigateTo } from '@/navigation';
import { toast } from 'sonner';

const amenitiesList = [
  { id: 'ac', label: 'Aire acondicionado' },
  { id: 'kitchen', label: 'Cocina' },
  { id: 'hot-tub', label: 'Bañera de hidromasaje' },
  { id: 'pets', label: 'Mascotas permitidas' },
  { id: 'crib', label: 'Cuna de viaje' },
  { id: 'wifi', label: 'Wi-Fi gratis' },
  { id: 'parking', label: 'Estacionamiento' },
  { id: 'washer', label: 'Lavadora' },
  { id: 'beach', label: 'Frente a la playa' },
  { id: 'fireplace', label: 'Chimenea' },
];

const categories = [
  'Vida de Montaña',
  'Vida Junto al Lago',
  'Vida de Surf',
  'Vida Urbana',
  'Apartamento',
  'Casa',
  'Hotel',
  'Restaurante',
];

const maxPhotos = 8;

async function resizePhoto(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error('Selecciona fotos JPG, PNG o WebP de hasta 15 MB');
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la foto');
    for (const width of [1440, 1080, 800, 600, 420, 300]) {
      const scale = Math.min(1, width / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL('image/jpeg', 0.76);
      if (photo.length <= 95000) return photo;
    }
    throw new Error('No se pudo reducir esta foto');
  } finally {
    image.close();
  }
}

export default function PropertyForm() {
  const path = window.location.pathname;
  const id = path.includes('/edit') ? path.split('/')[3] : null;
  const isEditing = Boolean(id);
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';
  const backPath = isOwner ? '/dashboard/my-properties' : '/dashboard/properties';
  const [saving, setSaving] = useState(false);
  
  const { managedProperties: properties, addProperty, updateProperty } = useData();

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    location: '',
    address: '',
    category: isOwner ? 'Apartamento' : categories[0],
    guests: 2,
    bedrooms: 1,
    bathrooms: 1,
    pricePerNight: 0,
    rateCurrency: (user?.preferredCurrency ?? '') as ChargeCurrency | '',
    images: [] as string[],
    amenities: [] as string[],
    featured: false,
    isActive: !isOwner,
    ownerId: null as number | null,
  });

  const [owners, setOwners] = useState<User[]>([]);
  useEffect(() => {
    if (isOwner) return;
    usersAPI.getAll().then((users: User[]) => setOwners(users.filter(user => user.role === 'owner')))
      .catch(() => toast.error('No se pudieron cargar los dueños'));
  }, [isOwner]);
  const [imageUrls, setImageUrls] = useState('');
  const [readingPhotos, setReadingPhotos] = useState(false);

  useEffect(() => {
    if (isEditing && id) {
      const property = properties.find((p) => String(p.id) === id);
      if (property) {
        setFormData({
          title: property.title,
          description: property.description,
          location: property.location,
          address: property.address,
          category: property.category,
          guests: property.guests,
          bedrooms: property.bedrooms,
          bathrooms: property.bathrooms,
          pricePerNight: property.pricePerNight,
          rateCurrency: property.rateCurrency ?? '',
          images: property.images,
          amenities: property.amenities,
          featured: property.featured,
          isActive: property.isActive,
          ownerId: property.ownerId == null ? null : Number(property.ownerId),
        });
      }
    }
  }, [id, isEditing, properties]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || readingPhotos) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const isActive = submitter?.value === 'publish';
    if (isActive && formData.images.length === 0) {
      toast.error('Agrega al menos una imagen para publicar');
      return;
    }

    if (!formData.rateCurrency) {
      toast.error('Selecciona la moneda de la tarifa');
      return;
    }
    const propertyData = { ...formData, rateCurrency: formData.rateCurrency, isActive, rating: 4.5 };

    setSaving(true);
    try {
      if (isEditing && id) {
        await updateProperty(id, propertyData);
      } else {
        await addProperty({ ...propertyData, assignedCleaners: [], bookingIds: [] });
      }
      toast.success(isActive ? 'Propiedad publicada' : 'Borrador guardado');
      navigateTo(backPath);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el activo');
    } finally {
      setSaving(false);
    }
  };

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    if (formData.images.length + files.length > maxPhotos) {
      toast.error(`Puedes agregar hasta ${maxPhotos} fotos`);
      return;
    }
    setReadingPhotos(true);
    try {
      const photos: string[] = [];
      for (const file of files) photos.push(await resizePhoto(file));
      setFormData(previous => ({ ...previous, images: [...previous.images, ...photos] }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudieron leer las fotos');
    } finally {
      setReadingPhotos(false);
    }
  }

  function importUrls() {
    const urls = [...new Set(imageUrls.split(/\r?\n/).map(url => url.trim()).filter(Boolean))]
      .filter(url => !formData.images.includes(url));
    if (!urls.length) return;
    if (formData.images.length + urls.length > maxPhotos) {
      toast.error(`Puedes agregar hasta ${maxPhotos} fotos`);
      return;
    }
    if (urls.some(url => {
      try { return url.length > 2000 || !['http:', 'https:'].includes(new URL(url).protocol); }
      catch { return true; }
    })) {
      toast.error('Pega un enlace HTTP o HTTPS válido por línea');
      return;
    }
    setFormData(previous => ({ ...previous, images: [...previous.images, ...urls] }));
    setImageUrls('');
  }

  const removeImage = (index: number) => {
    setFormData({
      ...formData,
      images: formData.images.filter((_, i) => i !== index),
    });
  };

  const toggleAmenity = (amenityId: string) => {
    setFormData({
      ...formData,
      amenities: formData.amenities.includes(amenityId)
        ? formData.amenities.filter((a) => a !== amenityId)
        : [...formData.amenities, amenityId],
    });
  };

  if (isEditing && !properties.some(property => String(property.id) === id)) {
    return (
      <div className="space-y-3">
        <p>La propiedad no está disponible.</p>
        <Button variant="outline" onClick={() => navigateTo(backPath)}>Volver a propiedades</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={() => navigateTo(backPath)}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {isEditing ? 'Editar propiedad' : isOwner ? 'Agregar apartamento' : 'Nueva propiedad'}
          </h1>
          <p className="text-gray-500">
            {isEditing ? 'Actualiza los detalles de la propiedad' : 'Completa la información del nuevo alojamiento'}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {!isOwner && <label className="block text-sm">Dueño del activo
          <select className="mt-1 block w-full rounded-md border bg-white p-2" value={formData.ownerId ?? ''}
            onChange={event => setFormData(previous => ({ ...previous, ownerId: event.target.value ? Number(event.target.value) : null }))}>
            <option value="">Sin dueño asignado</option>
            {owners.map(owner => <option key={owner.id} value={owner.id}>{owner.firstName} {owner.lastName}</option>)}
          </select>
        </label>}
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Main Info */}
          <div className="lg:col-span-2 space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Información Principal</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label htmlFor="title">Título</Label>
                  <Input
                    id="title"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="Ej: El Après | Estudio con vistas"
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="description">Descripción</Label>
                  <Textarea
                    id="description"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Describe la propiedad..."
                    rows={4}
                    required
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="location">Ubicación</Label>
                    <Input
                      id="location"
                      value={formData.location}
                      onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                      placeholder="Ej: Whistler"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="address">Dirección</Label>
                    <Input
                      id="address"
                      value={formData.address}
                      onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                      placeholder="Dirección completa"
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="category">Categoría</Label>
                  <select
                    id="category"
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full h-10 px-3 rounded-md border border-input bg-background"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </CardContent>
            </Card>

            {/* Images */}
            <Card>
              <CardHeader>
                <CardTitle>Imágenes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <label htmlFor="property-photos" className="block text-sm font-medium">Subir fotos desde tu equipo</label>
                <Input id="property-photos" type="file" accept="image/jpeg,image/png,image/webp" multiple
                  disabled={saving || readingPhotos || formData.images.length >= maxPhotos}
                  onChange={event => { void addFiles(event.target.files); event.target.value = ''; }} />
                <p className="text-sm text-gray-600">{readingPhotos ? 'Preparando fotos…' : `${formData.images.length}/${maxPhotos} fotos · JPG, PNG o WebP`}</p>

                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Importar desde enlaces</summary>
                  <label htmlFor="property-photo-urls" className="mt-2 block text-gray-600">Pega un enlace de imagen por línea</label>
                  <Textarea id="property-photo-urls" value={imageUrls} onChange={e => setImageUrls(e.target.value)} />
                  <Button type="button" onClick={importUrls} variant="outline" className="mt-2"
                    disabled={saving || readingPhotos}>Importar enlaces</Button>
                </details>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  {formData.images.map((image, index) => (
                    <div key={index} className="relative aspect-video rounded-lg overflow-hidden group">
                      <img src={image} alt={`Imagen ${index + 1}`} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => removeImage(index)}
                        className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                  {formData.images.length === 0 && (
                    <div className="aspect-video rounded-lg border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-gray-400">
                      <Upload className="w-8 h-8 mb-2" />
                      <span className="text-sm">Agrega imágenes</span>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Amenities */}
            <Card>
              <CardHeader>
                <CardTitle>Comodidades</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-2">
                  {amenitiesList.map((amenity) => (
                    <button
                      key={amenity.id}
                      type="button"
                      onClick={() => toggleAmenity(amenity.id)}
                      className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${
                        formData.amenities.includes(amenity.id)
                          ? 'bg-teal-500 text-white'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {amenity.label}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Detalles</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <Label htmlFor="guests">Huéspedes</Label>
                    <Input
                      id="guests"
                      type="number"
                      min={1}
                      max={20}
                      value={formData.guests}
                      onChange={(e) => setFormData({ ...formData, guests: parseInt(e.target.value) })}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="bedrooms">Hab.</Label>
                    <Input
                      id="bedrooms"
                      type="number"
                      min={1}
                      max={10}
                      value={formData.bedrooms}
                      onChange={(e) => setFormData({ ...formData, bedrooms: parseInt(e.target.value) })}
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="bathrooms">Baños</Label>
                    <Input
                      id="bathrooms"
                      type="number"
                      min={1}
                      max={10}
                      value={formData.bathrooms}
                      onChange={(e) => setFormData({ ...formData, bathrooms: parseInt(e.target.value) })}
                      required
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="rateCurrency">Moneda de la tarifa</Label>
                  <select id="rateCurrency" className="mb-3 block w-full rounded-md border bg-white p-2" required
                    value={formData.rateCurrency}
                    onChange={event => setFormData({ ...formData, rateCurrency: event.target.value as ChargeCurrency | '' })}>
                    <option value="">Selecciona USD o CLP</option>
                    <option value="USD">USD · Dólar estadounidense</option>
                    <option value="CLP">CLP · Peso chileno</option>
                  </select>
                  <Label htmlFor="price">Precio por noche</Label>
                  <Input
                    id="price"
                    type="number"
                    min={formData.rateCurrency === 'USD' ? 0.01 : 1}
                    step={formData.rateCurrency === 'USD' ? 0.01 : 1}
                    max={99999999.99}
                    value={formData.pricePerNight || ''}
                    onChange={(e) => setFormData({ ...formData, pricePerNight: Number(e.target.value) })}
                    required
                  />
                </div>
              </CardContent>
            </Card>

            {!isOwner && <Card>
              <CardHeader>
                <CardTitle>Configuración</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {!isOwner && <div className="flex items-center justify-between">
                  <div>
                    <Label className="font-medium">Propiedad destacada</Label>
                    <p className="text-sm text-gray-500">Aparecerá en la página principal</p>
                  </div>
                  <Switch
                    checked={formData.featured}
                    onCheckedChange={(checked) => setFormData({ ...formData, featured: checked })}
                  />
                </div>}


              </CardContent>
            </Card>}

            <div className="flex gap-3">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => navigateTo(backPath)}
              >
                Cancelar
              </Button>
              <Button type="submit" value="draft" variant="outline" disabled={saving || readingPhotos}>
                Guardar borrador
              </Button>
              <Button type="submit" value="publish" disabled={saving || readingPhotos} className="flex-1 bg-teal-600 hover:bg-teal-700">
                {saving ? 'Guardando…' : formData.isActive && isEditing ? 'Guardar y mantener publicado' : 'Publicar'}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
