# Backend Firebase — Proyecto Finanzas

Esta carpeta contiene toda la infraestructura backend en **Firebase** de forma independiente al código Android (`app/`), por lo que Gradle no se ve afectado.

## Estructura

- `firebase.json`: configuración de Firestore, Cloud Functions y Emuladores locales.
- `.firebaserc.example`: plantilla con el ID de tu proyecto Firebase (cópialo a `.firebaserc`).
- `firestore.rules`: reglas de seguridad estrictas por usuario y validación de tipos.
- `firestore.indexes.json`: índices compuestos para consultas de transacciones y auditoría.
- `schema.md`: documentación de todas las colecciones y campos en Firestore.
- `functions/`: Cloud Functions en Node.js (inicialización de cuenta, bitácora de auditoría, cálculo de presupuestos y resumen financiero).

## Pasos para activar Firebase

1. **Crear proyecto en Firebase Console:**
   - Ve a [Firebase Console](https://console.firebase.google.com/) y crea un proyecto.
   - Activa **Authentication** → Método **Correo electrónico / Contraseña**.
   - Activa **Cloud Firestore** en modo producción.
2. **Conectar la app Android:**
   - Registra una app Android en Firebase Console con el `applicationId` de tu app (`app.tally.expenses` para release y `app.tally.expenses.dev` para debug, o el nuevo ID si ya hiciste rebranding).
   - Descarga `google-services.json` y colócalo en `app/google-services.json` (el plugin `com.google.gms.google-services` se aplicará automáticamente al compilar).
3. **Desplegar reglas e índices desde esta carpeta (`backend/`):**
   ```bash
   cd backend
   cp .firebaserc.example .firebaserc
   # Edita .firebaserc con tu Project ID real
   npm --prefix functions install
   firebase login
   firebase deploy --only firestore:rules,firestore:indexes,functions
   ```
4. **Probar en local con Firebase Emulator Suite (opcional):**
   ```bash
   cd backend
   firebase emulators:start
   ```
