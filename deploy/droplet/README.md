# Instalar Rentasaas en un Droplet Ubuntu 24.04

Esta configuración usa Nginx para servir React y dirigir `/api` al servicio Express. La API escucha en `127.0.0.1:3001` y systemd la reinicia si falla. El servidor web y ambos componentes usan el mismo dominio. Para PostgreSQL puedes usar una base existente o una base local dedicada al proyecto.

## Preparar el servidor

1. Entra por SSH con tu llave o por **Web Console** de DigitalOcean. Comprueba qué procesos usan los puertos 80, 443 y 3001 antes de agregar el sitio.
2. Instala Nginx, Git y Node.js 24 con npm. El binario `node` debe estar disponible en el PATH del sistema porque systemd ejecuta la API con una cuenta de servicio. Para una base local, instala también PostgreSQL y crea una base y un usuario exclusivos de Rentasaas.
3. Coloca la revisión preparada en `/srv/rentasaas`. Ejecuta `npm ci` en `backend/`. En `app/`, ejecuta `npm ci` seguido de `VITE_API_URL=/api npm run build`.
4. Crea el usuario y grupo de sistema `rentasaas` y permite que lea el código de la API. El usuario de Nginx necesita acceso de lectura a `/srv/rentasaas/app/dist/`. Mantén los directorios de código y compilación bajo control de la cuenta que despliega.

## Configurar la API y la base

1. Copia `api.env.example` a `/etc/rentasaas/api.env` con propietario root y permisos `0600`. Configura el dominio, la cadena PostgreSQL y las dos claves. Para una base nueva, genera cada clave por separado con `openssl rand -hex 32`. Si restauras una base que contiene ajustes cifrados, conserva su `ENCRYPTION_KEY`.
2. Para una base nueva, ejecuta `npm run db:init` desde `backend/`, con `DATABASE_URL`, `ADMIN_EMAIL` y `ADMIN_PASSWORD` definidos en el entorno. Para una base restaurada, aplica `backend/migrations/whatsapp-reservations.sql` y conserva las cuentas existentes. Consulta también [la guía de DigitalOcean](../../DIGITALOCEAN.md#preparar-postgresql) para la configuración del certificado CA. Una base PostgreSQL local puede escuchar solo en loopback.
3. Copia `rentasaas.service` a `/etc/systemd/system/`. Ejecuta `sudo systemctl daemon-reload` y `sudo systemctl enable --now rentasaas`.
4. Comprueba que `curl -fsS http://127.0.0.1:3001/api/ready` responde con estado `ready`. Para diagnosticar el arranque usa `sudo journalctl -u rentasaas -n 50`.

## Publicar el sitio de pruebas

1. Crea el registro DNS del dominio apuntando a la IPv4 pública del Droplet. Reemplaza `rentasaas.example.com` en `rentasaas.nginx` y `FRONTEND_URL` por ese dominio.
2. Copia `rentasaas.nginx` a `/etc/nginx/sites-available/rentasaas` y crea su enlace en `/etc/nginx/sites-enabled/`. Ejecuta `sudo nginx -t` y recarga Nginx si la comprobación pasa.
3. Configura HTTPS para el dominio, por ejemplo con Certbot para Nginx. En el firewall permite HTTP y HTTPS. Express y PostgreSQL pueden permanecer privados. Usa HTTPS antes de iniciar sesión con credenciales reales.
4. Abre `/login` para comprobar la navegación de React. Comprueba también `https://TU_DOMINIO/api/ready` e inicia sesión con el administrador de pruebas.

La configuración inicial desactiva los cobros. El envío real por WhatsApp requiere los valores de Meta descritos en [la guía de WhatsApp Business](../../DIGITALOCEAN.md#envío-automático-con-whatsapp-business) y una plantilla aprobada que apunte al dominio público.
