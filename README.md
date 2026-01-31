# Bot de Telegram para Bioimpedancia

Bot de Telegram para registrar mediciones de báscula de bioimpedancia. Permite introducir los 7 valores en un único mensaje y exportarlos a CSV.

## 🚀 Inicio Rápido

### 1. Clonar y configurar

```bash
git clone <tu-repo>
cd bot
npm install
```

### 2. Configurar variables de entorno

Copia el archivo de ejemplo y edítalo:

```bash
cp .env.example .env
```

Edita `.env` con tus credenciales:

```env
TELEGRAM_TOKEN=tu_token_de_botfather
DATABASE_URL=postgresql://user:password@host:5432/database
ADMIN_USER_IDS=123456789  # Opcional
```

### 3. Crear la base de datos

Ejecuta el script SQL en tu PostgreSQL:

```bash
psql $DATABASE_URL -f schema.sql
```

### 4. Compilar y ejecutar

```bash
npm run build
npm start
```

Para desarrollo con hot-reload:

```bash
npm run dev
# En otra terminal:
npm start
```

## 📱 Uso del Bot

### Registrar una medición

Envía los 7 valores en una línea:

```
82.5 24.4 55.7 50.2 4.0 25.0 1600
```

El orden es:
1. **Peso** (kg)
2. **Grasa corporal** (%)
3. **Agua corporal** (%)
4. **Masa muscular** (%)
5. **Masa ósea** (kg)
6. **IMC**
7. **Metabolismo basal** (kcal)

### Comandos disponibles

| Comando | Descripción |
|---------|-------------|
| `/start` | Muestra instrucciones |
| `/help` | Muestra ayuda |
| `/history` | Últimas 5 mediciones |
| `/export` | Exporta últimos 90 días |
| `/export all` | Exporta todo |
| `/export 30d` | Exporta últimos 30 días |
| `/export since 2024-01-01` | Exporta desde fecha |
| `/cancel` | Cancela confirmación pendiente |

## 🚀 Despliegue en Railway

1. Crear proyecto en [Railway](https://railway.app)
2. Importar repositorio desde GitHub
3. Añadir servicio PostgreSQL
4. Configurar variables de entorno:
   - `TELEGRAM_TOKEN`
   - `DATABASE_URL` (se autocompleta con el servicio PostgreSQL)
5. Desplegar

El bot se mantendrá activo automáticamente.

## 📁 Estructura del Proyecto

```
bot/
├── src/
│   ├── index.ts          # Punto de entrada
│   ├── config.ts         # Configuración
│   ├── db.ts             # Base de datos
│   ├── handlers/
│   │   ├── message.ts    # Procesa mediciones
│   │   └── export.ts     # Comando /export
│   └── utils/
│       ├── parse.ts      # Parseo y validación
│       └── csv.ts        # Generación CSV
├── schema.sql            # Estructura BD
├── package.json
├── tsconfig.json
├── .env.example
└── README.md
```

## ✅ Validación de Rangos

El bot valida que los valores estén dentro de rangos razonables:

| Métrica | Rango |
|---------|-------|
| Peso | 30-250 kg |
| Grasa | 3-60% |
| Agua | 30-80% |
| Músculo | 10-80% |
| Hueso | 0.5-6 kg |
| IMC | 10-60 |
| Metabolismo | 800-5000 kcal |

Si un valor está fuera de rango, el bot pedirá confirmación antes de guardarlo.

## 📝 Licencia

ISC
