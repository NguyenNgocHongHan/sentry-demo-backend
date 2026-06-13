import * as Sentry from "@sentry/node";
import { nodeProfilingIntegration } from "@sentry/profiling-node";
import express from "express";
import cors from "cors";
import dotenv from "dotenv";

// Tải cấu hình biến môi trường
dotenv.config();

const PORT = process.env.PORT || 5001;
const SENTRY_DSN = process.env.SENTRY_DSN || process.env.VITE_SENTRY_DSN;

// 1. Khởi tạo Sentry SDK v8 trước khi import hoặc cấu hình bất kỳ route nào của Express
if (SENTRY_DSN) {
  console.log(`[Sentry] Khởi tạo Sentry với DSN: ${SENTRY_DSN}`);
  Sentry.init({
    dsn: SENTRY_DSN,
    integrations: [
      nodeProfilingIntegration(),
    ],
    // Tracing / Performance
    tracesSampleRate: 1.0, // Chụp 100% giao dịch để demo
    // Profiling
    profilesSampleRate: 1.0,
  });
} else {
  console.warn("[Sentry Warning] Không tìm thấy SENTRY_DSN. Sentry sẽ không hoạt động cho đến khi bạn cấu hình DSN.");
}

const app = express();

app.use(cors());
app.use(express.json());

// Ghi nhận log cơ bản cho mỗi request
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
  
  // Ghi nhận một Breadcrumb khi có HTTP Request đi qua middleware
  Sentry.addBreadcrumb({
    category: "http",
    message: `Đang xử lý request: ${req.method} ${req.url}`,
    level: "info",
    data: {
      method: req.method,
      url: req.url,
      ip: req.ip,
    }
  });
  next();
});

// API lấy tin tức (Mô phỏng Custom Span cho query database)
app.get("/api/news", async (req, res, next) => {
  try {
    // Đo lường hiệu năng bằng Sentry.startSpan
    const news = await Sentry.startSpan({
      name: "GET /api/news (Lấy danh sách tin tức)",
      op: "http.server",
    }, async (requestSpan) => {
      
      // Tạo một Custom Span con mô phỏng việc đọc dữ liệu từ DB (với độ trễ ngẫu nhiên)
      return await Sentry.startSpan({
        name: "query-news-database",
        op: "db.query",
      }, async (dbSpan) => {
        const latency = Math.floor(Math.random() * 300) + 150; // Trễ từ 150-450ms
        dbSpan.setAttribute("db.system", "mongodb");
        dbSpan.setAttribute("db.operation", "find");
        dbSpan.setAttribute("db.simulated_latency_ms", latency);

        await new Promise((resolve) => setTimeout(resolve, latency));

        return [
          {
            id: 1,
            title: "Sentry SDK v8 có gì mới?",
            content: "Sentry v8 sử dụng OpenTelemetry làm nền tảng giúp đo lường hiệu năng sâu hơn, ổn định hơn và tích hợp dễ dàng hơn.",
            author: "Admin",
            date: "2026-06-12"
          },
          {
            id: 2,
            title: "Tại sao nên dùng Breadcrumbs?",
            content: "Breadcrumbs hoạt động như hộp đen máy bay. Khi ứng dụng bị sập, bạn sẽ biết chính xác các bước người dùng đã làm trước đó.",
            author: "Senior Dev",
            date: "2026-06-11"
          },
          {
            id: 3,
            title: "Sử dụng Custom Spans để tối ưu hóa",
            content: "Nếu API của bạn bị chậm, Custom Spans giúp phân rã thời gian xử lý: phần nào do database, phần nào do gọi API bên thứ ba.",
            author: "Performance Expert",
            date: "2026-06-10"
          }
        ];
      });
    });

    res.json(news);
  } catch (error) {
    next(error);
  }
});

// API đặt hàng (Mô phỏng checkout & trigger lỗi)
app.post("/api/order", async (req, res, next) => {
  const { customerName, item, price, quantity } = req.body;

  // Ghi nhận Breadcrumb về thông tin đơn hàng
  Sentry.addBreadcrumb({
    category: "order",
    message: `Bắt đầu xử lý đơn hàng cho khách: ${customerName || "Khách vãng lai"}`,
    level: "info",
    data: { item, price, quantity }
  });

  try {
    const result = await Sentry.startSpan({
      name: "POST /api/order (Xử lý đơn hàng)",
      op: "http.server",
    }, async (orderSpan) => {
      
      // Custom Span 1: Xác thực thanh toán
      const paymentResult = await Sentry.startSpan({
        name: "validate-payment-transaction",
        op: "payment.validate",
      }, async (paymentSpan) => {
        const latency = Math.floor(Math.random() * 100) + 50; // 50-150ms
        await new Promise((resolve) => setTimeout(resolve, latency));

        paymentSpan.setAttribute("payment.amount", price * quantity);

        // Mô phỏng lỗi nếu giá trị đơn hàng quá lớn (> 1000)
        if (price * quantity > 1000) {
          paymentSpan.setStatus({ code: 2, message: "payment_failed" }); // 2 đại diện cho Error/Aborted trong OTel status
          paymentSpan.setAttribute("payment.error_reason", "limit_exceeded");
          throw new Error(`Thanh toán thất bại: Đơn hàng trị giá $${price * quantity} vượt quá hạn mức $1000 của tài khoản demo.`);
        }

        return { status: "success" };
      });

      // Custom Span 2: Lưu vào database giả lập
      const orderId = await Sentry.startSpan({
        name: "save-order-to-database",
        op: "db.write",
      }, async (dbSpan) => {
        const latency = Math.floor(Math.random() * 150) + 80; // 80-230ms
        await new Promise((resolve) => setTimeout(resolve, latency));

        const generatedId = `ORD-${Math.floor(100000 + Math.random() * 900000)}`;
        dbSpan.setAttribute("db.table", "orders");
        dbSpan.setAttribute("db.generated_id", generatedId);
        
        return generatedId;
      });

      return {
        success: true,
        orderId,
        message: "Đặt hàng thành công!"
      };
    });

    res.json(result);
  } catch (error) {
    // Chuyển lỗi sang express error handler để Sentry ghi nhận
    next(error);
  }
});

// API cố tình trigger lỗi backend
app.get("/api/trigger-error", (req, res) => {
  Sentry.addBreadcrumb({
    category: "debug",
    message: "Người dùng click nút trigger lỗi từ backend",
    level: "warning"
  });

  throw new Error("Lỗi giả lập từ Backend Sentry Demo Server!");
});

// Route kiểm tra trạng thái server
app.get("/api/status", (req, res) => {
  res.json({
    status: "ok",
    sentryActive: !!SENTRY_DSN,
    message: "Node.js Express Server đang hoạt động."
  });
});

// 2. Thiết lập Express Error Handler của Sentry SDK v8
// Hàm này phải được đặt SAU tất cả các router nhưng TRƯỚC các middleware xử lý lỗi tùy chỉnh của bạn
Sentry.setupExpressErrorHandler(app);

// Middleware xử lý lỗi tùy chỉnh để trả về JSON cho client
app.use((err, req, res, next) => {
  console.error("[Backend Error]", err.message);
  res.status(500).json({
    success: false,
    error: err.message,
    sentryEventId: res.sentry // Sentry tự động gắn sentry event ID vào response object
  });
});

app.listen(PORT, () => {
  console.log(`====================================================`);
  console.log(`Server đang chạy tại http://localhost:${PORT}`);
  console.log(`API News:   http://localhost:${PORT}/api/news`);
  console.log(`API Status: http://localhost:${PORT}/api/status`);
  console.log(`====================================================`);
});
