package app.tally.expenses;

import android.content.Context;

import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.firebase.FirebaseApp;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.UserProfileChangeRequest;
import com.google.firebase.firestore.CollectionReference;
import com.google.firebase.firestore.DocumentReference;
import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.FieldValue;
import com.google.firebase.firestore.FirebaseFirestore;
import com.google.firebase.firestore.QuerySnapshot;
import com.google.firebase.firestore.SetOptions;
import com.google.firebase.firestore.Source;
import com.google.firebase.firestore.WriteBatch;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Manages Firebase Authentication and Cloud Firestore synchronization for the WebView bridge.
 * Safely handles cases where google-services.json has not been configured yet.
 */
final class FirebaseManager {
    interface JsonCallback {
        void onResult(String json);
    }

    private static final int MAX_BATCH_WRITES = 400;
    private final Context appContext;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean initialized;

    FirebaseManager(Context context) {
        this.appContext = context.getApplicationContext();
        ensureInit();
    }

    private synchronized boolean ensureInit() {
        if (initialized) return true;
        if (!FirebaseApp.getApps(appContext).isEmpty()) {
            initialized = true;
            return true;
        }
        try {
            initialized = FirebaseApp.initializeApp(appContext) != null;
        } catch (RuntimeException ignored) {
            initialized = false;
        }
        return initialized;
    }

    boolean isConfigured() {
        return ensureInit();
    }

    String getStatusJson() {
        JSONObject out = new JSONObject();
        try {
            boolean configured = isConfigured();
            out.put("configured", configured);
            if (!configured) {
                out.put("signedIn", false);
                return out.toString();
            }
            FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
            out.put("signedIn", user != null);
            if (user != null) {
                out.put("uid", user.getUid());
                out.put("email", user.getEmail() != null ? user.getEmail() : "");
                out.put("username", user.getDisplayName() != null ? user.getDisplayName() : "");
            }
        } catch (JSONException ignored) { }
        return out.toString();
    }

    void register(final String username, final String email, final String password, final JsonCallback cb) {
        if (!isConfigured()) {
            cb.onResult(errorJson("NOT_CONFIGURED", "Agrega google-services.json en app/ para activar Firebase."));
            return;
        }
        final String cleanName = username != null ? username.trim() : "";
        final String cleanEmail = email != null ? email.trim() : "";
        if (cleanName.length() < 2 || cleanEmail.isEmpty() || password == null || password.length() < 6) {
            cb.onResult(errorJson("INVALID_INPUT", "Usuario (min 2), correo valido y clave (min 6) requeridos."));
            return;
        }
        FirebaseAuth auth = FirebaseAuth.getInstance();
        auth.createUserWithEmailAndPassword(cleanEmail, password).addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null || task.getResult().getUser() == null) {
                Exception e = task.getException();
                cb.onResult(errorJson("REGISTER_FAILED", e != null ? e.getLocalizedMessage() : "No se pudo registrar."));
                return;
            }
            FirebaseUser user = task.getResult().getUser();
            UserProfileChangeRequest profile = new UserProfileChangeRequest.Builder()
                    .setDisplayName(cleanName)
                    .build();
            user.updateProfile(profile).addOnCompleteListener(pTask ->
                    executor.execute(() -> {
                        try {
                            FirebaseFirestore db = FirebaseFirestore.getInstance();
                            DocumentReference userDoc = db.collection("users").document(user.getUid());
                            Map<String, Object> data = new HashMap<>();
                            data.put("uid", user.getUid());
                            data.put("username", cleanName);
                            data.put("email", cleanEmail);
                            data.put("currency", "");
                            data.put("createdAt", FieldValue.serverTimestamp());
                            data.put("lastLoginAt", FieldValue.serverTimestamp());
                            data.put("updatedAt", FieldValue.serverTimestamp());
                            await(userDoc.set(data, SetOptions.merge()));
                            writeAudit(db, user.getUid(), "REGISTER", "Usuario registrado: " + cleanName);
                            cb.onResult(authOkJson(user.getUid(), cleanEmail, cleanName));
                        } catch (Exception e) {
                            cb.onResult(authOkJson(user.getUid(), cleanEmail, cleanName));
                        }
                    })
            );
        });
    }

    void login(final String email, final String password, final JsonCallback cb) {
        if (!isConfigured()) {
            cb.onResult(errorJson("NOT_CONFIGURED", "Agrega google-services.json en app/ para activar Firebase."));
            return;
        }
        final String cleanEmail = email != null ? email.trim() : "";
        if (cleanEmail.isEmpty() || password == null || password.isEmpty()) {
            cb.onResult(errorJson("INVALID_INPUT", "Ingresa correo y contrasena."));
            return;
        }
        FirebaseAuth auth = FirebaseAuth.getInstance();
        auth.signInWithEmailAndPassword(cleanEmail, password).addOnCompleteListener(task -> {
            if (!task.isSuccessful() || task.getResult() == null || task.getResult().getUser() == null) {
                Exception e = task.getException();
                cb.onResult(errorJson("LOGIN_FAILED", e != null ? e.getLocalizedMessage() : "Credenciales incorrectas."));
                return;
            }
            FirebaseUser user = task.getResult().getUser();
            executor.execute(() -> {
                String name = user.getDisplayName() != null ? user.getDisplayName() : "";
                try {
                    FirebaseFirestore db = FirebaseFirestore.getInstance();
                    DocumentReference userDoc = db.collection("users").document(user.getUid());
                    DocumentSnapshot snap = await(userDoc.get());
                    if (snap.exists() && snap.getString("username") != null) {
                        name = snap.getString("username");
                    }
                    Map<String, Object> update = new HashMap<>();
                    update.put("lastLoginAt", FieldValue.serverTimestamp());
                    update.put("email", user.getEmail() != null ? user.getEmail() : cleanEmail);
                    if (!name.isEmpty()) update.put("username", name);
                    await(userDoc.set(update, SetOptions.merge()));
                    writeAudit(db, user.getUid(), "LOGIN", "Inicio de sesion en Android");
                } catch (Exception ignored) { }
                cb.onResult(authOkJson(user.getUid(), user.getEmail() != null ? user.getEmail() : cleanEmail, name));
            });
        });
    }

    void logout(final JsonCallback cb) {
        if (!isConfigured()) {
            cb.onResult(errorJson("NOT_CONFIGURED", "Firebase no configurado."));
            return;
        }
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        // Right away, not on the executor: it would wait behind queued pushes (offline, each waits up to 30 s).
        // The audit entry is best effort and not waited for.
        if (user != null) {
            try {
                Map<String, Object> log = new HashMap<>();
                log.put("action", "LOGOUT");
                log.put("detail", "Cierre de sesion");
                log.put("platform", "android");
                log.put("createdAt", FieldValue.serverTimestamp());
                FirebaseFirestore.getInstance().collection("users").document(user.getUid())
                        .collection("audit_logs").add(log);
            } catch (RuntimeException ignored) { }
        }
        FirebaseAuth.getInstance().signOut();
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("signedIn", false);
        } catch (JSONException ignored) { }
        cb.onResult(out.toString());
    }

    void pushState(final String stateJson, final JsonCallback cb) {
        if (!isConfigured()) {
            cb.onResult(errorJson("NOT_CONFIGURED", "Firebase no configurado."));
            return;
        }
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        if (user == null) {
            cb.onResult(errorJson("NOT_SIGNED_IN", "Debes iniciar sesion para sincronizar."));
            return;
        }
        executor.execute(() -> {
            try {
                JSONObject state = new JSONObject(stateJson);
                FirebaseFirestore db = FirebaseFirestore.getInstance();
                DocumentReference userRef = db.collection("users").document(user.getUid());

                JSONObject settings = state.optJSONObject("settings");
                Map<String, Object> meta = settings != null ? jsonToMap(settings) : new HashMap<>();
                JSONArray types = state.optJSONArray("types");
                if (types != null) meta.put("types", jsonArrayToList(types));
                meta.put("updatedAt", FieldValue.serverTimestamp());
                await(userRef.collection("meta").document("settings").set(meta, SetOptions.merge()));

                Map<String, Object> userPatch = new HashMap<>();
                userPatch.put("updatedAt", FieldValue.serverTimestamp());
                if (settings != null && settings.has("cur")) {
                    userPatch.put("currency", settings.optString("cur", ""));
                }
                await(userRef.set(userPatch, SetOptions.merge()));

                int totalSynced = 0;
                totalSynced += syncCollection(userRef.collection("accounts"), state.optJSONArray("accounts"));
                totalSynced += syncCollection(userRef.collection("categories"), state.optJSONArray("cats"));
                totalSynced += syncCollection(userRef.collection("transactions"), state.optJSONArray("txns"));
                totalSynced += syncCollection(userRef.collection("loans"), state.optJSONArray("loans"));
                totalSynced += syncCollection(userRef.collection("assets"), state.optJSONArray("assets"));

                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("count", totalSynced);
                out.put("syncedAt", System.currentTimeMillis());
                cb.onResult(out.toString());
            } catch (Exception e) {
                cb.onResult(errorJson("SYNC_PUSH_FAILED", e.getLocalizedMessage() != null ? e.getLocalizedMessage() : "Error al subir datos."));
            }
        });
    }

    void pullState(final JsonCallback cb) {
        if (!isConfigured()) {
            cb.onResult(errorJson("NOT_CONFIGURED", "Firebase no configurado."));
            return;
        }
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        if (user == null) {
            cb.onResult(errorJson("NOT_SIGNED_IN", "Debes iniciar sesion para descargar datos."));
            return;
        }
        executor.execute(() -> {
            try {
                FirebaseFirestore db = FirebaseFirestore.getInstance();
                DocumentReference userRef = db.collection("users").document(user.getUid());

                Task<DocumentSnapshot> settingsTask = userRef.collection("meta").document("settings").get(Source.SERVER);
                Task<QuerySnapshot> accTask = userRef.collection("accounts").get(Source.SERVER);
                Task<QuerySnapshot> catTask = userRef.collection("categories").get(Source.SERVER);
                Task<QuerySnapshot> txnTask = userRef.collection("transactions").get(Source.SERVER);
                Task<QuerySnapshot> loanTask = userRef.collection("loans").get(Source.SERVER);
                Task<QuerySnapshot> assetTask = userRef.collection("assets").get(Source.SERVER);

                await(Tasks.whenAllComplete(settingsTask, accTask, catTask, txnTask, loanTask, assetTask));

                JSONObject state = new JSONObject();
                state.put("v", 8);

                DocumentSnapshot settingsSnap = settingsTask.getResult();
                JSONObject settingsJson = new JSONObject();
                JSONArray typesJson = new JSONArray();
                if (settingsSnap != null && settingsSnap.exists() && settingsSnap.getData() != null) {
                    Map<String, Object> raw = settingsSnap.getData();
                    Object tObj = raw.remove("types");
                    raw.remove("updatedAt");
                    settingsJson = new JSONObject(raw);
                    if (tObj instanceof List) typesJson = new JSONArray((List<?>) tObj);
                }
                state.put("settings", settingsJson);
                state.put("types", typesJson);
                state.put("accounts", snapToArray(accTask.getResult()));
                state.put("cats", snapToArray(catTask.getResult()));
                state.put("txns", snapToArray(txnTask.getResult()));
                state.put("loans", snapToArray(loanTask.getResult()));
                state.put("assets", snapToArray(assetTask.getResult()));

                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("state", state);
                cb.onResult(out.toString());
            } catch (Exception e) {
                cb.onResult(errorJson("SYNC_PULL_FAILED", e.getLocalizedMessage() != null ? e.getLocalizedMessage() : "Error al descargar datos."));
            }
        });
    }

    void saveBackup(final String stateJson, final String summaryJson, final JsonCallback cb) {
        if (!isConfigured()) {
            cb.onResult(errorJson("NOT_CONFIGURED", "Firebase no configurado."));
            return;
        }
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        if (user == null) {
            cb.onResult(errorJson("NOT_SIGNED_IN", "Inicia sesion para guardar respaldo en la nube."));
            return;
        }
        executor.execute(() -> {
            try {
                FirebaseFirestore db = FirebaseFirestore.getInstance();
                DocumentReference userRef = db.collection("users").document(user.getUid());
                Map<String, Object> doc = new HashMap<>();
                doc.put("createdAt", FieldValue.serverTimestamp());
                doc.put("version", 8);
                doc.put("summary", summaryJson != null ? jsonToMap(new JSONObject(summaryJson)) : new HashMap<>());
                doc.put("payloadJson", stateJson);
                await(userRef.collection("backups").add(doc));
                writeAudit(db, user.getUid(), "CLOUD_BACKUP", "Respaldo guardado en Firestore");

                JSONObject out = new JSONObject();
                out.put("ok", true);
                cb.onResult(out.toString());
            } catch (Exception e) {
                cb.onResult(errorJson("BACKUP_FAILED", e.getLocalizedMessage() != null ? e.getLocalizedMessage() : "Error al respaldar."));
            }
        });
    }

    private int syncCollection(CollectionReference col, JSONArray items) throws Exception {
        Set<String> keepIds = new HashSet<>();
        List<BatchOp> ops = new ArrayList<>();

        if (items != null) {
            for (int i = 0; i < items.length(); i++) {
                JSONObject item = items.optJSONObject(i);
                if (item == null) continue;
                String id = item.optString("id", "").trim();
                if (id.isEmpty()) continue;
                keepIds.add(id);
                Map<String, Object> data = jsonToMap(item);
                data.put("updatedAt", FieldValue.serverTimestamp());
                ops.add(new BatchOp(col.document(id), data, false));
            }
        }

        QuerySnapshot existing = await(col.get());
        for (DocumentSnapshot doc : existing.getDocuments()) {
            if (!keepIds.contains(doc.getId())) {
                ops.add(new BatchOp(doc.getReference(), null, true));
            }
        }

        commitOps(col.getFirestore(), ops);
        return keepIds.size();
    }

    private void commitOps(FirebaseFirestore db, List<BatchOp> ops) throws Exception {
        for (int i = 0; i < ops.size(); i += MAX_BATCH_WRITES) {
            WriteBatch batch = db.batch();
            int end = Math.min(i + MAX_BATCH_WRITES, ops.size());
            for (int j = i; j < end; j++) {
                BatchOp op = ops.get(j);
                if (op.delete) batch.delete(op.ref);
                else batch.set(op.ref, op.data);
            }
            await(batch.commit());
        }
    }

    /** Waits for a Firestore task, at most 30 s: offline, a write only finishes once the server has it, and a sign-out
     *  or sync must not wait for that forever. */
    private static <T> T await(Task<T> task) throws Exception {
        return Tasks.await(task, 30, TimeUnit.SECONDS);
    }

    private void writeAudit(FirebaseFirestore db, String uid, String action, String detail) throws Exception {
        Map<String, Object> log = new HashMap<>();
        log.put("action", action);
        log.put("detail", detail);
        log.put("platform", "android");
        log.put("createdAt", FieldValue.serverTimestamp());
        await(db.collection("users").document(uid).collection("audit_logs").add(log));
    }

    private static JSONArray snapToArray(QuerySnapshot snap) {
        JSONArray arr = new JSONArray();
        if (snap == null) return arr;
        for (DocumentSnapshot doc : snap.getDocuments()) {
            Map<String, Object> data = doc.getData();
            if (data == null) continue;
            data.remove("updatedAt");
            if (!data.containsKey("id")) data.put("id", doc.getId());
            arr.put(new JSONObject(data));
        }
        return arr;
    }

    private static Map<String, Object> jsonToMap(JSONObject obj) throws JSONException {
        Map<String, Object> map = new HashMap<>();
        Iterator<String> keys = obj.keys();
        while (keys.hasNext()) {
            String key = keys.next();
            Object val = obj.get(key);
            if (val == JSONObject.NULL) continue;
            if (val instanceof JSONObject) val = jsonToMap((JSONObject) val);
            else if (val instanceof JSONArray) val = jsonArrayToList((JSONArray) val);
            map.put(key, val);
        }
        return map;
    }

    private static List<Object> jsonArrayToList(JSONArray arr) throws JSONException {
        List<Object> list = new ArrayList<>(arr.length());
        for (int i = 0; i < arr.length(); i++) {
            Object val = arr.get(i);
            if (val == JSONObject.NULL) continue;
            if (val instanceof JSONObject) val = jsonToMap((JSONObject) val);
            else if (val instanceof JSONArray) val = jsonArrayToList((JSONArray) val);
            list.add(val);
        }
        return list;
    }

    private static String authOkJson(String uid, String email, String username) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", true);
            out.put("signedIn", true);
            out.put("uid", uid);
            out.put("email", email);
            out.put("username", username);
        } catch (JSONException ignored) { }
        return out.toString();
    }

    private static String errorJson(String code, String message) {
        JSONObject out = new JSONObject();
        try {
            out.put("ok", false);
            out.put("code", code);
            out.put("message", message != null ? message : code);
        } catch (JSONException ignored) { }
        return out.toString();
    }

    private static final class BatchOp {
        final DocumentReference ref;
        final Map<String, Object> data;
        final boolean delete;

        BatchOp(DocumentReference ref, Map<String, Object> data, boolean delete) {
            this.ref = ref;
            this.data = data;
            this.delete = delete;
        }
    }
}
