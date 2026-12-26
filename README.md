# PayPal Checkout — Demo (Express + Frontend)

> README hướng dẫn chạy project, sơ đồ hoạt động, giải thích ngắn gọn và mô tả các API.

---

## Mục lục

1. Run source (chạy project)
2. Sơ đồ hoạt động (FE — BE — PayPal)
3. Giải thích ngắn gọn
4. Các API — mô tả & hướng dẫn chạy (Postman / curl)
5. Webhook (ngrok) — cách cấu hình
6. Mẹo debug & logs

---

## 1) Run source

**Yêu cầu:** Node.js (>= 16), npm.

1. Clone / copy project vào thư mục `paypal-demo`.
2. Tạo file `.env` ở root với nội dung (đặt giá trị thực từ PayPal Sandbox):

```
PAYPAL_CLIENT_ID=YOUR_SANDBOX_CLIENT_ID
PAYPAL_CLIENT_SECRET=YOUR_SANDBOX_SECRET
PAYPAL_MODE=sandbox
PAYPAL_WEBHOOK_ID=  # optional, set when you register webhook in Dashboard
PORT=3000
```

3. Cài dependencies:

```bash
npm install express axios dotenv cors
```

4. Chạy server (local):

```bash
node server.js
# hoặc dùng script nếu có: npm run dev
```

5. Mở frontend (nếu bạn có folder `public/`):

`http://localhost:3000`

---

## 2) Sơ đồ hoạt động (FE — BE — PayPal)

```
[User Browser]  <--(1) load page--  [FE static served by Express]
    |
    | (2) user clicks PayPal button -> FE calls
    v
[Backend /create-order] --(3)--> PayPal Orders API (create) --> returns orderID
    ^                                             |
    |                                             v
    |<-- (4) FE receives orderID, PayPal popup opens where user logs in and approves --|
    |
    | (5) After approval, FE calls backend /capture-order/:orderID  (recommended)
    v
[Backend /capture-order/:orderID] --(6)--> PayPal Orders API (capture)
    |
    | (7) Backend logs & saves order (DB or in-memory)
    v
[DB / In-memory store]

Optional: PayPal sends server-to-server webhook events to /webhook (requires public URL/ngrok)

[PayPal] --(webhook)--> [Backend /webhook] --> verify signature -> save event
```

---

## 3) Giải thích ngắn gọn

* **FE (frontend)**: tải PayPal JS SDK (client-id từ `/config`), tạo order bằng gọi `/create-order`, hiển thị PayPal button, và khi user approve thì gọi `/capture-order/:orderID` để backend thực hiện capture và lưu.
* **BE (backend)**: có endpoints tạo order, capture order, đọc order từ PayPal API, list orders đã lưu, và webhook receiver.
* **PayPal**: xử lý thanh toán, trả về `orderId` và capture result. Webhook là cách payPal thông báo server khi có event theo đăng ký.

---

## 4) Các API — mô tả & ví dụ

Giả sử server chạy `http://localhost:3000`.

### 1. `GET /health`

* Mục đích: kiểm tra server đang chạy.
* Ví dụ:

  * `GET http://localhost:3000/health`
  * Response: `{ "ok": true, "time": "..." }`

### 2. `GET /config`

* Trả về `clientId` (PayPal Sandbox client id) và mode.
* Dùng FE để load SDK.

### 3. `POST /create-order`

* Body (JSON): `{ "value": "10.00", "currency": "USD" }`
* Mục đích: tạo order trên PayPal, trả về `order` object (chứa `id`).
* Curl:

```
curl -X POST http://localhost:3000/create-order \
  -H "Content-Type: application/json" \
  -d '{"value":"10.00","currency":"USD"}'
```

### 4. `POST /capture-order/:orderID`

* Path param: `orderID` lấy từ response của `/create-order` hoặc PayPal frontend.
* Mục đích: server gọi PayPal API để capture và **lưu** thông tin (DB/in-memory).
* Ví dụ:

```
POST http://localhost:3000/capture-order/6W024592JV407810H
```

* Response: `{ ok: true, capture: { ... } }` hoặc lỗi với `details`.

### 5. `GET /order/:id`

* Lấy thông tin order trực tiếp từ PayPal API (server side).
* Ví dụ:

```
GET http://localhost:3000/order/6W024592JV407810H
```

### 6. `GET /orders`

* Trả về danh sách orders đã lưu từ `saveOrderToDB` (in-memory demo).

### 7. `GET /orders/:id`

* Lấy 1 order đã lưu (by orderId).

### 8. `POST /webhook`

* PayPal sẽ POST event ở endpoint này (server-to-server). Handler hiện tại log và lưu event nếu `event_type === 'PAYMENT.CAPTURE.COMPLETED'`.
* **Lưu ý:** trong production bạn cần verify signature (mình có code mẫu verify bằng `/v1/notifications/verify-webhook-signature`).

---

## 5) Hướng dẫn test bằng Postman (step-by-step)

1. **Health:**

   * Method: GET
   * URL: `http://localhost:3000/health` → Send → should return JSON ok.

2. **Create order:**

   * Method: POST
   * URL: `http://localhost:3000/create-order`
   * Headers: `Content-Type: application/json`
   * Body raw JSON: `{ "value": "10.00", "currency": "USD" }`
   * Send → copy `id` from response (orderID).

3. **Capture order:**

   * Method: POST
   * URL: `http://localhost:3000/capture-order/{orderID}`
   * No body required
   * Send → response contains capture details. Check server terminal logs too.

4. **List saved orders:**

   * Method: GET
   * URL: `http://localhost:3000/orders` → view saved records.

5. **Simulate webhook (Postman):**

   * Method: POST
   * URL: `http://localhost:3000/webhook`
   * Headers: `Content-Type: application/json`
   * Body: sample payload (example below)

Sample webhook body (PAYMENT.CAPTURE.COMPLETED):

```json
{
  "id": "WH-123456789",
  "event_type": "PAYMENT.CAPTURE.COMPLETED",
  "resource": {
    "id": "5O190127TN364715T",
    "status": "COMPLETED",
    "amount": { "currency_code": "USD", "value": "10.00" },
    "supplementary_data": { "related_ids": { "order_id": "6W024592JV407810H" } }
  }
}
```

---

## 6) Webhook thật (ngrok) — cách setup

1. Cài ngrok: [https://ngrok.com/](https://ngrok.com/)
2. Chạy: `ngrok http 3000` → copy `https://xxxxxx.ngrok.io`
3. Vào PayPal Developer Dashboard → My Apps & Credentials → chọn App (Sandbox) → Webhooks → Add Webhook

   * Webhook URL: `https://xxxxxx.ngrok.io/webhook`
   * Events: chọn `PAYMENT.CAPTURE.COMPLETED` (và event khác bạn muốn)
   * Tạo xong: copy **Webhook ID** và gán vào `.env` `PAYPAL_WEBHOOK_ID`
4. Mỗi khi PayPal gửi webhook, ngrok sẽ forward request tới `http://localhost:3000/webhook` → server verify (nếu bạn cài verify) và lưu.

---

## 7) Mẹo debug & logs

* Luôn mở terminal chạy `node server.js` để xem log: capture response, saved orders, webhook logs.
* Kiểm tra Network tab (DevTools) xem frontend có gọi `/create-order` và `/capture-order`.
* Nếu PayPal popup auto-login bằng tài khoản seller -> logout / dùng incognito / login bằng sandbox personal buyer account.
* Nếu webhook không tới: kiểm tra ngrok, webhook URL trong PayPal dashboard, và firewall.

---

## 8) Muốn nâng cấp (gợi ý)

* Thay `saveOrderToDB` bằng MongoDB / Postgres (mình có thể viết mẫu kết nối).
* Thêm webhook signature verification (mình có code mẫu ở phần trước).
* Thêm auth cho API (JWT/Basic) nếu bạn dùng production.

---

Nếu bạn muốn, mình sẽ tạo **Postman collection** JSON tiếp theo để bạn import — hoặc **sửa `saveOrderToDB` thành MongoDB** và gửi code luôn. Nói mình chọn phương án nào, mình làm tiếp.

---
## 📚 Dạy Học Online

Bên cạnh tài liệu miễn phí, mình còn mở các khóa học online:

- **Lập trình web cơ bản → nâng cao**
- **Ứng dụng về AI và Automation**
- **Kỹ năng phỏng vấn & xây CV IT**

### Thông Tin Đăng Ký

- 🌐 Website: [https://codewebkhongkho.com](https://codewebkhongkho.com)
- 📧 Email: nguyentientai10@gmail.com
- 📞 Zalo/Hotline: 0798805741

---

## 💖 Donate Ủng Hộ

Nếu bạn thấy các source hữu ích và muốn mình tiếp tục phát triển nội dung miễn phí, hãy ủng hộ mình bằng cách donate.  
Mình sẽ sử dụng kinh phí cho:

- 🌐 Server, domain, hosting
- 🛠️ Công cụ bản quyền (IDE, plugin…)
- 🎓 Học bổng, quà tặng cho cộng đồng

### QR Code Ngân Hàng

Quét QR để ủng hộ nhanh:

<img src="https://res.cloudinary.com/ecommerce2021/image/upload/v1760680573/abbank_yjbpat.jpg" alt="QR Code ABBank" width="300">


**QR Code ABBank**  
- Chủ tài khoản: Nguyễn Tiến Tài  
- Ngân hàng: NGAN HANG TMCP AN BINH  
- Số tài khoản: 1651002972052

---

## 📞 Liên Hệ
- 📚 Tiktok Dạy Học: [@code.web.khng.kh](https://www.tiktok.com/@code.web.khng.kh)
- 💻 GitHub: [fdhhhdjd](https://github.com/fdhhhdjd)
- 📧 Email: [nguyentientai10@gmail.com](mailto:nguyentientai10@gmail.com)

Cảm ơn bạn đã quan tâm & chúc bạn học tập hiệu quả! Have a nice day <3!!