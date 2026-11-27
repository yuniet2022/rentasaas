# Despliegue en DigitalOcean App Platform

La especificación `.do/app.yaml` compila el sitio React desde `app/` y ejecuta Express desde `backend/`. App Platform sirve ambos en un mismo dominio HTTPS y conserva `/api` al enrutar a Express. Las rutas del frontend, como `/login`, usan `index.html`.

## Preparar PostgreSQL

Usa una base PostgreSQL administrada. Para una instalación nueva, crea una base vacía y permite temporalmente el acceso desde el equipo donde ejecutarás la inicialización. Si ya tienes datos, restaura una copia verificada de la base existente en PostgreSQL y omite la inicialización. Conserva la clave de cifrado anterior si la base restaurada contiene configuraciones cifradas.

En una copia local del repositorio, instala las dependencias con `cd backend && npm ci`. Configura temporalmente estas variables en tu entorno local y ejecuta `npm run db:init` desde `backend/`:

| Variable | Valor |
| --- | --- |
| `DATABASE_URL` | Cadena de conexión de PostgreSQL de DigitalOcean |
| `DATABASE_CA_CERT` | Contenido PEM del certificado CA del clúster, con sus saltos de línea |
| `ADMIN_EMAIL` | Correo del primer administrador |
| `ADMIN_PASSWORD` | Contraseña de al menos 16 caracteres y como máximo 72 bytes UTF-8 |

La inicialización crea el esquema y el administrador en una sola transacción. Si el esquema ya existe, el comando falla y revierte la transacción.

## Crear la aplicación

1. Sube los cambios a GitHub. La especificación apunta a `main`. Para probar otra rama, cambia `branch` en ambos componentes antes de importar el archivo.
2. Usa `.do/app.yaml` como especificación de App Platform. Antes de lanzar la aplicación, agrega a las variables de ejecución del componente `api` los valores de `DATABASE_URL`, `DATABASE_CA_CERT`, `JWT_SECRET` y `ENCRYPTION_KEY`. Guárdalos como secretos en App Platform. Para una instalación nueva, genera por separado cada clave con `openssl rand -hex 32`.
3. Autoriza el acceso de la aplicación al PostgreSQL administrado en **Trusted Sources**. Retira el acceso temporal del equipo cuando termines. Si usas un dominio propio, agrégalo en App Platform y configúralo como dominio principal.
4. Abre el dominio asignado, comprueba que `/api/health` responde HTTP 200 y entra por `/login` con la cuenta de administrador. El inicio de sesión verifica también la conexión a PostgreSQL.
