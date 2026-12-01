"use strict";

const { onDocumentCreated } = require("firebase-functions/v2/firestore");

const DEFAULT_SETTINGS = {
  cur: "",
  week: 1,
  clock: "24",
  home: "day",
  theme: "system",
  haptics: true,
  hapticLevel: 3,
  donut: "both",
};

/**
 * Cuando se crea el documento /users/{userId}, inicializa sus settings por defecto
 * si aun no existen y registra el evento de creacion en audit_logs.
 */
exports.onUserDocCreated = (db, FieldValue) =>
  onDocumentCreated("users/{userId}", async event => {
    const userId = event.params.userId;
    const settingsRef = db.collection("users").doc(userId).collection("meta").doc("settings");
    const snap = await settingsRef.get();

    const batch = db.batch();
    if (!snap.exists) {
      batch.set(settingsRef, {
        ...DEFAULT_SETTINGS,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const auditRef = db.collection("users").doc(userId).collection("audit_logs").doc();
    batch.set(auditRef, {
      action: "USER_INITIALIZED",
      detail: "Perfil y configuracion inicial creados",
      platform: "cloud-function",
      createdAt: FieldValue.serverTimestamp(),
    });

    await batch.commit();
  });
