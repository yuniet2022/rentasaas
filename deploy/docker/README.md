# Rentasaas junto a un Caddy existente

Este proyecto Compose crea su propio PostgreSQL con un volumen dedicado. El frontend se conecta a la red de Caddy con el alias `rentasaas-web`. Los tres contenedores se comunican por la red de Rentasaas y no publican puertos en el host.

Desde `deploy/docker/`, copia `.env.example` a `.env` y déjalo con permisos `0600`. Configura el dominio, el nombre de la red de Caddy y las tres claves. Genera cada una por separado con `openssl rand -hex 32`. Para una instalación con datos existentes, conserva la clave de cifrado anterior.

## Primera instalación

1. Ejecuta `docker compose config --quiet` para comprobar la configuración sin imprimir secretos.
2. Inicia PostgreSQL con `docker compose up -d --wait db`.
3. Ejecuta `docker compose run --rm --build api sh`. Dentro de la sesión de ese contenedor, define `ADMIN_EMAIL` y `ADMIN_PASSWORD` en el entorno y ejecuta `npm run db:init`. Para una base restaurada, aplica la migración de WhatsApp del repositorio en lugar de inicializar el esquema.
4. Ejecuta `docker compose up -d --build --wait`. Comprueba `docker compose ps` antes de configurar el sitio en Caddy.

## Caddy

Agrega un bloque separado a la configuración que carga el Caddy activo. Cambia el dominio de ejemplo por el tuyo.

```caddyfile
reservas.example.com {
    reverse_proxy rentasaas-web:80
}
```

Una vez que el DNS apunte al Droplet, valida la configuración completa con `caddy validate` y aplícala con `caddy reload` desde el contenedor de Caddy. Conserva los bloques existentes. Comprueba el sitio de LeadHub y después `/login` y `/api/ready` bajo el nuevo dominio.

Los cobros quedan deshabilitados para esta instalación de pruebas.

## Actualizar una instalación existente con perfiles y equipos

Aplica la migración antes de reconstruir los servicios. En una instalación nueva, `npm run db:init` ya la ejecuta.

```bash
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/account-profiles.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/owner-approval.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/property-archive.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/booking-charge-details.sql
docker compose up -d --build --wait
```
