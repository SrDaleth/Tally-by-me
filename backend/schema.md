# Modelo de Datos en Cloud Firestore

Todas las colecciones están aisladas por usuario bajo `/users/{userId}` y protegidas por `firestore.rules` (`request.auth.uid == userId`).

## Colecciones

### 1. `/users/{userId}` (Documento de perfil)
| Campo | Tipo | Descripción |
| :--- | :--- | :--- |
| `uid` | `string` | ID de Firebase Authentication |
| `username` | `string` | Nombre de usuario visible |
| `email` | `string` | Correo electrónico |
| `currency` | `string` | Moneda principal (ej. `USD`, `COP`, `EUR`) |
| `createdAt` | `timestamp` | Fecha de registro |
| `lastLoginAt` | `timestamp` | Último inicio de sesión |
| `updatedAt` | `timestamp` | Última actualización |

### 2. `/users/{userId}/meta/settings`
Preferencias de la app sincronizadas entre dispositivos (`cur`, `week`, `clock`, `home`, `theme`, `haptics`, `hapticLevel`, `donut`, `remind`, `updatedAt`).

### 3. `/users/{userId}/accounts/{accountId}`
Cuentas financieras (`id`, `name`, `type`, `currency`, `archived`, `color`, `icon`, `updatedAt`).

### 4. `/users/{userId}/categories/{categoryId}`
Categorías de ingresos y gastos (`id`, `name`, `e`, `c`, `i`, `kind`: `"out"` \| `"in"`, `hidden`, `updatedAt`).

### 5. `/users/{userId}/transactions/{txnId}`
Movimientos completos (`id`, `type`: `"expense"` \| `"income"` \| `"transfer"` \| `"loan"` \| `"adjust"`, `amount` (con signo en `adjust`), `currency`, `date`, `ts`, `account`, `to`, `toAmount`, `cat`, `payee`, `note`, `loan`, `dir`, `principal`, `due`, `onTop`, `feeOf`, `feeId`, `archived`, `updatedAt`).

### 6. `/users/{userId}/loans/{loanId}`
Préstamos recibidos o otorgados (`id`, `kind`: `"borrow"` \| `"lend"`, `person`, `note`, `updatedAt`).

### 7. `/users/{userId}/assets/{assetId}`
Activos de patrimonio (`id`, `name`, `value`, `currency`, `kind`, `note`, `updatedAt`).

### 8. `/users/{userId}/budgets/{budgetId}`
Presupuestos mensuales por categoría (`id`, `catId`, `month`: `"YYYY-MM"`, `limit`, `currency`, `updatedAt`).

### 9. `/users/{userId}/backups/{backupId}`
Instantáneas completas de respaldo en la nube (`createdAt`, `version`, `summary`, `payloadJson`).

### 10. `/users/{userId}/audit_logs/{logId}`
Bitácora de auditoría (`action`, `detail`, `platform`, `createdAt`).
