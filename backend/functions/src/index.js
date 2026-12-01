"use strict";

const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

initializeApp();

const db = getFirestore();

const { onUserDocCreated } = require("./auth");
const { onTxnWritten } = require("./audit");
const { getMonthlySummary } = require("./budgets");

exports.onUserDocCreated = onUserDocCreated(db, FieldValue);
exports.onTxnWritten = onTxnWritten(db, FieldValue);
exports.getMonthlySummary = getMonthlySummary(db);
