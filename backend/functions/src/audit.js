"use strict";

const { onDocumentWritten } = require("firebase-functions/v2/firestore");

/**
 * Registra en audit_logs cualquier creacion, modificacion o eliminacion
 * de transacciones para trazabilidad financiera.
 */
exports.onTxnWritten = (db, FieldValue) =>
  onDocumentWritten("users/{userId}/transactions/{txnId}", async event => {
    const { userId, txnId } = event.params;
    const before = event.data && event.data.before.exists ? event.data.before.data() : null;
    const after = event.data && event.data.after.exists ? event.data.after.data() : null;

    let action = "TXN_UPDATED";
    if (!before && after) action = "TXN_CREATED";
    else if (before && !after) action = "TXN_DELETED";

    const refData = after || before || {};
    await db
      .collection("users")
      .doc(userId)
      .collection("audit_logs")
      .add({
        action,
        txnId,
        type: refData.type || "",
        amount: typeof refData.amount === "number" ? refData.amount : 0,
        platform: "cloud-function",
        createdAt: FieldValue.serverTimestamp(),
      });
  });
