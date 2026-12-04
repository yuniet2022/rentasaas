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
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/property-rate-currency.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/owner-currency.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/owner-stripe-connect.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/guest-stripe-checkout.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/guest-stripe-production.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/owner-whatsapp.sql
docker compose exec -T db psql -U rentasaas -d rentasaas -v ON_ERROR_STOP=1 -1 \
  < ../../backend/migrations/booking-payment-links.sql
docker compose up -d --build --wait
```

### Preparar las pasarelas de pago

En **Configuración → Configuración de Pagos**, el administrador puede abrir el portal de cada proveedor y comprobar qué variables faltan. El panel muestra si la API cargó la configuración y el entorno seleccionado. Para comprobar la validez de las credenciales y los pagos hace falta una prueba con el proveedor.

Agrega únicamente las variables de las pasarelas que quieras preparar a `deploy/docker/.env`. Usa `.env.example` como referencia y conserva las variables existentes.

| Método | Moneda prevista | Variables |
| --- | --- | --- |
| Stripe, para Visa y otras tarjetas | USD o CLP | `STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`. Usa claves de prueba de la misma cuenta. El endpoint del webhook es `https://<dominio>/api/webhooks/stripe`. |
| PayPal | USD | `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` y `PAYPAL_MODE=sandbox`. |
| Transbank Webpay Plus | CLP | `WEBPAY_ENABLED=true` y `WEBPAY_ENVIRONMENT=integration` usan las credenciales de prueba del SDK. Producción requiere el código de comercio y la clave de Transbank. |

Aplica cambios de configuración con `docker compose up -d --wait api` desde `deploy/docker` y pulsa **Actualizar estado** en el panel. Este Compose mantiene deshabilitado el inicio de pagos. Mercado Pago y el cobro desde el enlace de Booking.com requieren integración adicional.

### Enviar el enlace de una reserva de Booking.com por WhatsApp

En Meta WhatsApp Business, usa una plantilla aprobada con cuatro variables de texto en este orden: huésped, alojamiento, fecha de entrada y fecha de salida. Agrega un botón URL en la primera posición. Configura el enlace dinámico como `https://<dominio>/reserva#reserva={{1}}` y verifica que WhatsApp preserve el fragmento al abrirlo.

Configura `WHATSAPP_GRAPH_VERSION` en el `.env` de DigitalOcean y aplica el Compose.
Cada dueño abre **Configuración → WhatsApp Business → Conectar número** y guarda el ID
del número emisor, token de acceso, nombre de la plantilla y código de idioma. Rentasaas
consulta Meta para comprobar que el token tiene acceso al número antes de guardarlo cifrado.
Los alojamientos con dueño usan exclusivamente la conexión de ese dueño. Las variables
globales de WhatsApp se reservan para alojamientos sin dueño asignado.

El dueño registra la reserva con origen Booking.com, selecciona **Cobra el alojamiento**, introduce un importe positivo, el teléfono internacional y marca que el huésped autorizó el envío. La API programa un mensaje por reserva. La plantilla puede invitar al huésped a consultar su reserva y, cuando esté habilitado, completar el pago en su enlace privado.

Para una reserva existente, abre **Reservas → Enviar WhatsApp** y confirma el consentimiento del huésped. Pulsa **Actualizar** para consultar el estado. **Aceptado por WhatsApp** indica que Meta recibió la solicitud de envío.


### Conectar cuentas receptoras de los dueños en Stripe

Habilita Connect en la cuenta de plataforma de Stripe. En el entorno de pruebas, configura
`STRIPE_SECRET_KEY` con la clave de prueba de esa cuenta y `STRIPE_CONNECT_ENABLED=true` en
`deploy/docker/.env`. El dominio público de Rentasaas debe estar configurado en el despliegue.
Cada dueño abre **Configuración → Cobros → Conectar Stripe** y completa los datos en Stripe.
Los datos bancarios se introducen en Stripe y Rentasaas guarda el identificador de la cuenta.
Pruebas y producción usan cuentas receptoras separadas. Antes de habilitar Connect fuera de
pruebas, confirma con Stripe que la plataforma puede incorporar dueños en sus países.
Activa `STRIPE_GUEST_CHECKOUT_ENABLED=true` para habilitar Checkout desde el enlace privado
de una reserva confirmada con cuenta receptora conectada. En pruebas, usa una clave de prueba.
Los pagos de prueba se conservan separados de los ingresos y pagos reales.

Para producción, conecta las cuentas de los dueños usando la clave de producción de la plataforma.
En Stripe, configura el destino HTTPS `/api/webhooks/stripe-connect` con origen **cuentas conectadas**
y los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
`checkout.session.expired` y `charge.refunded`. Guarda el secreto de firma en
`STRIPE_CONNECT_WEBHOOK_SECRET`. Tras verificar el entorno del proveedor, configura
`STRIPE_GUEST_LIVE_ENABLED=true` y aplica el Compose. Este interruptor habilita únicamente
Checkout del enlace privado con la cuenta de cada dueño.


### Ofrecer enlaces de pago externos

En **Reservas → Enlaces de pago**, el dueño pega enlaces oficiales creados en sus cuentas
de PayPal Empresas para USD, o de Mercado Pago Chile y Transbank Webpay.cl para CLP.
Cada enlace se guarda en la reserva y se muestra desde el enlace privado del huésped.
Revisa el importe antes de publicar y confirma el abono en el portal del proveedor.
Retirar el enlace de Rentasaas no lo cancela en la plataforma de pago.


Los botones de Webpay.cl y PayPal en la reserva privada son enlaces de pago externos.
El inicio de transacciones de la integración anterior de Webpay Plus permanece desactivado
en este Compose. La consulta de transacciones registradas verifica los permisos de la reserva.
