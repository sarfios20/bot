# Bot de Telegram para Medición de Bioimpedancia

## 📋 Resumen

Bot de Telegram desarrollado en **Node.js + TypeScript** para registrar manualmente los resultados de una báscula de bioimpedancia. Permite introducir todos los valores en un único mensaje, guardarlos en PostgreSQL y exportarlos a CSV.

---

## 🎯 Objetivo

Recoger de forma sencilla las métricas de una báscula no-smart y almacenarlas para análisis posterior.

**Funcionalidades principales:**
- Interpretar los 7 valores de medición desde un mensaje de texto
- Validar rangos para evitar errores de entrada
- Guardar en PostgreSQL con fecha y usuario
- Exportar datos a CSV mediante comando

---

## 🧩 Datos Registrados

Cada medición consta de **7 valores** en el siguiente orden:

| # | Métrica | Unidad | Ejemplo |
|---|---------|--------|---------|
| 1 | Peso | kg | 82.5 |
| 2 | Grasa corporal (BF) | % | 24.4 |
| 3 | Agua corporal | % | 55.7 |
| 4 | Masa muscular | % | 50.2 |
| 5 | Masa ósea | kg | 4.0 |
| 6 | BMI (Índice de Masa Corporal) | - | 25.0 |
| 7 | BMR (Metabolismo Basal) | kcal | 1600 |

### Formato de Entrada

Los valores se envían separados por **espacios o comas**. Se acepta `.` o `,` como separador decimal.

```
82.5 24.4 55.7 50.2 4.0 25.0 1600
```
```
82,5 24,4 55,7 50,2 4 25 1600
```

---

## ✅ Validación de Rangos

| Métrica | Rango Válido |
|---------|--------------|
| Peso | 30 – 250 kg |
| BF | 3 – 60 % |
| Agua | 30 – 80 % |
| Músculo | 10 – 80 % |
| Hueso | 0.5 – 6 kg |
| BMI | 10 – 60 |
| BMR | 800 – 5000 kcal |

**Comportamiento ante valores fuera de rango:**
- El bot advierte cuál valor es sospechoso
- Solicita confirmación (doble entrada) antes de guardar
- Ayuda a evitar errores tipográficos

---

## 🗃 Base de Datos (PostgreSQL)

### Estructura de la Tabla

```sql
CREATE TABLE measurements (
    id          SERIAL PRIMARY KEY,
    user_id     BIGINT NOT NULL,
    ts          TIMESTAMPTZ NOT NULL DEFAULT now(),
    weight_kg   REAL,
    bf_pct      REAL,
    water_pct   REAL,
    muscle_pct  REAL,
    bone_kg     REAL,
    bmi         REAL,
    bmr_kcal    REAL
);

CREATE INDEX ON measurements (user_id, ts DESC);
```

### Campos

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | SERIAL | Identificador único |
| `user_id` | BIGINT | ID de usuario de Telegram |
| `ts` | TIMESTAMPTZ | Marca de tiempo UTC |
| `weight_kg` | REAL | Peso en kg |
| `bf_pct` | REAL | Grasa corporal % |
| `water_pct` | REAL | Agua corporal % |
| `muscle_pct` | REAL | Masa muscular % |
| `bone_kg` | REAL | Masa ósea kg |
| `bmi` | REAL | Índice de masa corporal |
| `bmr_kcal` | REAL | Metabolismo basal kcal |

---

## 📤 Exportación CSV

### Comando `/export`

| Variante | Descripción |
|----------|-------------|
| `/export` | Últimos 90 días (por defecto) |
| `/export all` | Todas las mediciones |
| `/export 30d` | Últimos 30 días |
| `/export since YYYY-MM-DD` | Desde fecha específica |

### Formato del CSV

```csv
timestamp,weight_kg,bf_pct,water_pct,muscle_pct,bone_kg,bmi,bmr_kcal
2026-01-31T10:30:00Z,82.5,24.4,55.7,50.2,4.0,25.0,1600
```

**Seguridad:** Solo el usuario propietario puede exportar sus datos (o admins definidos en `ADMIN_USER_IDS`).

---

## 🤖 Comandos del Bot

| Comando | Descripción |
|---------|-------------|
| `/start` | Muestra instrucciones de uso |
| `/help` | Muestra ayuda y formato esperado |
| `/export [opciones]` | Genera y envía CSV |
| `/history` | (Opcional) Últimos 5 registros |
| *Mensaje con 7 números* | Guarda la medición |

---

## ⚙ Configuración

### Variables de Entorno

| Variable | Requerida | Descripción |
|----------|-----------|-------------|
| `TELEGRAM_TOKEN` | ✅ | Token del bot (BotFather) |
| `DATABASE_URL` | ✅ | URL de conexión PostgreSQL |
| `ADMIN_USER_IDS` | ❌ | IDs de admins (separados por coma) |

### Stack Tecnológico

- **Runtime:** Node.js + TypeScript
- **Bot Framework:** grammY (o Telegraf)
- **Base de datos:** PostgreSQL (driver `pg`)
- **CSV:** `csv-stringify` o generación manual
- **Hosting:** Railway

---

## 📁 Estructura del Proyecto

```
/src
├── index.ts          # Punto de entrada, configura bot y handlers
├── config.ts         # Carga y valida variables de entorno
├── db.ts             # Conexión PostgreSQL y funciones de acceso
├── handlers/
│   ├── message.ts    # Procesa mensajes con números
│   └── export.ts     # Lógica del comando /export
└── utils/
    ├── parse.ts      # Extrae y valida números de una línea
    └── csv.ts        # Generación de CSV
schema.sql            # Script para crear la base de datos
package.json
tsconfig.json
README.md
```

---

## 🚀 Despliegue en Railway

1. Crear proyecto en Railway e importar repositorio desde GitHub
2. Añadir servicio PostgreSQL y obtener `DATABASE_URL`
3. Configurar variables de entorno:
   - `TELEGRAM_TOKEN`
   - `DATABASE_URL`
4. Definir start command:
   ```bash
   npm install && npm run build && npm start
   ```
5. Desplegar

---

## 🔮 Mejoras Futuras

- [ ] Cálculo automático de tendencias (promedios semanales, variación mensual)
- [ ] Gráficos de evolución
- [ ] Alertas ante cambios bruscos en métricas
- [ ] Múltiples perfiles por cuenta de Telegram
- [ ] Panel web para visualización de datos

---

## 📊 Flujo de Interacción

```
Usuario                          Bot
   |                              |
   |-- /start ------------------>|
   |<-- Instrucciones de uso ----|
   |                              |
   |-- "82.5 24.4 55.7 50.2      |
   |    4.0 25.0 1600" --------->|
   |                              |-- Parsea 7 valores
   |                              |-- Valida rangos
   |                              |-- Guarda en PostgreSQL
   |<-- ✅ Medición guardada ----|
   |                              |
   |-- /export 30d ------------->|
   |                              |-- Consulta últimos 30 días
   |                              |-- Genera CSV
   |<-- 📎 measurements.csv -----|
```
