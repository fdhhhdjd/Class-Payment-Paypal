// server.js (CommonJS) — extended with logging & simple persistence
const express = require("express");
const axios = require("axios");
const path = require("path");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.json()); // parse application/json

const APP_ROOT = path.resolve();
app.use(express.static(path.join(APP_ROOT, "public")));

// config
const PAYPAL_CLIENT = process.env.PAYPAL_CLIENT_ID || "";
const PAYPAL_SECRET = process.env.PAYPAL_CLIENT_SECRET || "";
const IS_SANDBOX = (process.env.PAYPAL_MODE || "sandbox") !== "live";
const PAYPAL_BASE = IS_SANDBOX
  ? "https://api-m.sandbox.paypal.com"
  : "https://api-m.paypal.com";

// ---------- Simple in-memory store (replace with real DB) ----------
const SAVED_ORDERS = []; // each item: { orderId, status, payer, purchase_units, rawCapture, createdAt }

async function saveOrderToDB(orderRecord) {
  // Simple in-memory save (for demo). Replace this function with real DB code.
  orderRecord.createdAt = new Date().toISOString();
  SAVED_ORDERS.push(orderRecord);
  console.log("Saved order to DB (in-memory):", orderRecord.orderId || orderRecord.id);
  return orderRecord;
}

/* Example: replace with MongoDB
const { MongoClient } = require('mongodb');
const MONGO_URL = process.env.MONGO_URL;
let mongoClient;
async function saveOrderToDB(orderRecord) {
  if (!mongoClient) {
    mongoClient = new MongoClient(MONGO_URL, { useNewUrlParser: true, useUnifiedTopology: true });
    await mongoClient.connect();
  }
  const db = mongoClient.db('payments');
  const res = await db.collection('orders').insertOne(orderRecord);
  return res;
}
*/

// ---------- PayPal helpers ----------
async function getAccessToken() {
  if (!PAYPAL_CLIENT || !PAYPAL_SECRET) {
    throw new Error("Missing PAYPAL_CLIENT_ID or PAYPAL_CLIENT_SECRET in .env");
  }
  const auth = Buffer.from(`${PAYPAL_CLIENT}:${PAYPAL_SECRET}`).toString("base64");
  const resp = await axios.post(
    `${PAYPAL_BASE}/v1/oauth2/token`,
    "grant_type=client_credentials",
    {
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      timeout: 10000,
    }
  );
  return resp.data.access_token;
}

// ---------- Config endpoint for frontend ----------
app.get("/config", (req, res) => {
  res.json({
    clientId: PAYPAL_CLIENT,
    mode: IS_SANDBOX ? "sandbox" : "live",
  });
});

// ---------- Create order ----------
app.post("/create-order", async (req, res) => {
  const { value = "1.00", currency = "USD" } = req.body || {};
  try {
    const accessToken = await getAccessToken();
    const orderBody = {
      intent: "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: currency,
            value: value.toString(),
          },
        },
      ],
    };
    const createResp = await axios.post(`${PAYPAL_BASE}/v2/checkout/orders`, orderBody, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      timeout: 10000,
    });
    res.json(createResp.data);
  } catch (err) {
    console.error("create-order error:", err.response?.data || err.message);
    res.status(500).json({ error: "create-order-failed", details: err.response?.data || err.message });
  }
});

// ---------- Capture order (and save to DB) ----------
app.post("/capture-order/:orderID", async (req, res) => {
  const orderID = req.params.orderID;
  if (!orderID) return res.status(400).json({ error: "missing-order-id" });

  try {
    const accessToken = await getAccessToken();

    // Capture the order
    const captureResp = await axios.post(
      `${PAYPAL_BASE}/v2/checkout/orders/${orderID}/capture`,
      {},
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        timeout: 10000,
      }
    );

    // LOG: full capture response (useful to inspect)
    console.log("=== PayPal capture response ===");
    console.log(JSON.stringify(captureResp.data, null, 2));

    // Parse useful pieces to save
    const captureData = captureResp.data;
    const purchaseUnits = captureData.purchase_units || [];
    const payer = captureData.payer || {};
    const status = captureData.status || (captureData.purchase_units && captureData.purchase_units[0]?.payments?.captures?.[0]?.status) || "UNKNOWN";

    // Build record
    const record = {
      orderId: captureData.id || orderID,
      status,
      payer,
      purchase_units: purchaseUnits,
      rawCapture: captureData,
    };

    // Save (in-memory or DB)
    await saveOrderToDB(record);

    // Respond back to frontend
    res.json({ ok: true, capture: captureData });
  } catch (err) {
    console.error("capture-order error:", err.response?.data || err.message || err);
    res.status(500).json({ error: "capture-failed", details: err.response?.data || err.message });
  }
});

// ---------- Get order info from PayPal API ----------
app.get("/order/:id", async (req, res) => {
  const orderId = req.params.id;
  try {
    const accessToken = await getAccessToken();
    const orderResp = await axios.get(`${PAYPAL_BASE}/v2/checkout/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    res.json(orderResp.data);
  } catch (err) {
    console.error("get-order error:", err.response?.data || err.message);
    res.status(500).json({ error: "get-order-failed", details: err.response?.data || err.message });
  }
});

// ---------- List saved orders (from our DB/store) ----------
app.get("/orders", (req, res) => {
  // You can add paging, filters here (status, date range, payer email, etc.)
  res.json({ total: SAVED_ORDERS.length, orders: SAVED_ORDERS });
});

app.get("/orders/:id", (req, res) => {
  const id = req.params.id;
  const found = SAVED_ORDERS.find((o) => o.orderId === id || o.id === id);
  if (!found) return res.status(404).json({ error: "not_found" });
  res.json(found);
});

// ---------- Webhook endpoint (log & optionally save) ----------
app.post("/webhook", express.json({ type: "*/*" }), async (req, res) => {
  // NOTE: In production you MUST verify the webhook signature using PayPal's verify API.
  console.log("=== PayPal Webhook Received ===");
  console.log("headers:", {
    id: req.headers["paypal-transmission-id"],
    sig: req.headers["paypal-transmission-sig"],
    alg: req.headers["paypal-transmission-alg"],
    cert: req.headers["paypal-auth-algo"],
  });
  console.log("body:", JSON.stringify(req.body, null, 2));

  // Example: if event is PAYMENT.CAPTURE.COMPLETED -> save to DB
  try {
    const event = req.body;
    if (event && event.event_type === "PAYMENT.CAPTURE.COMPLETED") {
      const resource = event.resource;
      // Map/normalize into our record format
      const record = {
        orderId: resource.supplementary_data && resource.supplementary_data.related_ids && resource.supplementary_data.related_ids.order_id
          ? resource.supplementary_data.related_ids.order_id
          : resource.id || `capture_${Date.now()}`,
        status: resource.status,
        payer: resource.payee || {},
        purchase_units: [{ amount: resource.amount }],
        rawCapture: resource,
        webhookEvent: event,
      };
      await saveOrderToDB(record);
    }
  } catch (e) {
    console.error("Error handling webhook save:", e && e.message ? e.message : e);
  }

  res.status(200).send("ok");
});

// ---------- Health ----------
app.get("/health", (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT} (mode: ${IS_SANDBOX ? "sandbox" : "live"})`);
});
