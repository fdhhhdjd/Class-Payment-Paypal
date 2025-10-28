// public/app.js
(async function () {
    const cfgResp = await fetch("http://localhost:3000/config");
    const cfg = await cfgResp.json();
    const PAYPAL_CLIENT_ID = cfg.clientId;
    const MODE = cfg.mode;

    console.log("PayPal Config:", cfg);
  
    // dynamically load PayPal SDK with client-id
    const script = document.createElement("script");
    script.src = `https://www.paypal.com/sdk/js?client-id=${PAYPAL_CLIENT_ID}&currency=USD`;
    script.onload = init;
    document.head.appendChild(script);
  
    const priceEl = document.getElementById("price");
    const qtyEl = document.getElementById("qty");
    const totalEl = document.getElementById("total");
    const messageEl = document.getElementById("message");
  
    function calcTotal() {
      const price = parseFloat(priceEl.innerText);
      const qty = parseInt(qtyEl.value, 10) || 1;
      const total = (price * qty).toFixed(2);
      totalEl.innerText = total;
      return total;
    }
    qtyEl.addEventListener("change", calcTotal);
    calcTotal();
  
    function showMsg(txt) {
      messageEl.innerText = txt;
    }
  
    function init() {
      // render paypal button
      paypal.Buttons({
        style: { layout: "vertical", color: "gold", shape: "rect", label: "paypal" },
        createOrder: async function (data, actions) {
          // compute amount on client
          const amount = calcTotal();
          // call server to create order
          const resp = await fetch("http://localhost:3000/create-order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ value: amount, currency: "USD" })
          });
          const dataResp = await resp.json();
          if (!resp.ok) {
            showMsg("Tạo order lỗi: " + JSON.stringify(dataResp));
            throw new Error("create-order failed");
          }
          return dataResp.id; // PayPal order ID
        },
        onApprove: async function (data, actions) {
          // capture on server
          const captureResp = await fetch(`http://localhost:3000/capture-order/${data.orderID}`, { method: "POST" });
          const captureData = await captureResp.json();
          if (!captureResp.ok) {
            showMsg("Capture thất bại: " + JSON.stringify(captureData));
          } else {
            console.log("Capture success", captureData);
            showMsg("Thanh toán thành công! ID: " + data.orderID);
          }
        },
        onError: function (err) {
          console.error(err);
          showMsg("Lỗi thanh toán: " + err.toString());
        },
        onCancel: function (data) {
          showMsg("Bạn đã huỷ giao dịch.");
        }
      }).render("#paypal-button-container");
    }
  })();
  