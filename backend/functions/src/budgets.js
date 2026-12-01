"use strict";

const { onCall, HttpsError } = require("firebase-functions/v2/https");

/**
 * Funcion HTTPS callable para obtener el resumen mensual del usuario autenticado:
 * ingresos, gastos, balance neto y cumplimiento de presupuestos por categoria.
 * Parametro esperado: { month: "YYYY-MM" }
 */
exports.getMonthlySummary = db =>
  onCall(async request => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Debes iniciar sesion para consultar tu resumen.");
    }
    const uid = request.auth.uid;
    const month = typeof request.data?.month === "string" ? request.data.month.trim() : "";
    if (!/^\d{4}-\d{2}$/.test(month)) {
      throw new HttpsError("invalid-argument", "El parametro month debe tener formato YYYY-MM.");
    }

    const userRef = db.collection("users").doc(uid);
    const [txnsSnap, budgetsSnap] = await Promise.all([
      userRef
        .collection("transactions")
        .where("date", ">=", `${month}-01`)
        .where("date", "<=", `${month}-31`)
        .get(),
      userRef.collection("budgets").where("month", "==", month).get(),
    ]);

    let totalIncome = 0;
    let totalExpense = 0;
    const byCategory = {};

    txnsSnap.forEach(doc => {
      const t = doc.data();
      const amt = typeof t.amount === "number" ? t.amount : 0;
      if (t.type === "income") {
        totalIncome += amt;
      } else if (t.type === "expense") {
        totalExpense += amt;
        if (t.cat) byCategory[t.cat] = (byCategory[t.cat] || 0) + amt;
      }
    });

    const budgets = [];
    budgetsSnap.forEach(doc => {
      const b = doc.data();
      const spent = byCategory[b.catId] || 0;
      budgets.push({
        id: doc.id,
        catId: b.catId,
        limit: b.limit,
        spent,
        remaining: b.limit - spent,
        exceeded: spent > b.limit,
      });
    });

    return {
      month,
      totalIncome,
      totalExpense,
      net: totalIncome - totalExpense,
      byCategory,
      budgets,
    };
  });
