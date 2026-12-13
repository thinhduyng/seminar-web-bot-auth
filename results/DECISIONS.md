# DECISIONS — các quyết định và sai khác so với AGENT_PLAN.md

Ghi theo thứ tự thời gian. Mỗi mục: quyết định, lý do.

## Môi trường / phạm vi (do người dùng chốt trước khi rời máy)
- Phạm vi: CORE + EXT + demo.
- Redis (EXT, W3 và `NONCE_STORE=redis`): máy không có `redis-server` và sudo cần mật khẩu, nên dùng Docker image `redis:7-alpine`, chỉ bind `127.0.0.1:6379`. Container được dừng và xóa khi chạy xong.
- Git: repo cục bộ trong `wba-lab/`, commit mỗi milestone, không push.
- Python: `pandas`/`matplotlib` cài trong venv cục bộ `wba-lab/.venv` (bằng `uv`), không đụng Python hệ thống.

## API thực tế của web-bot-auth@0.3.0 (đối chiếu với mục 2 của plan)
1. **Signature-Agent bắt buộc `https:`.** `parseSignatureAgentHeader` gọi `validateDiscoveryURI`, URI không phải `https://` thì ném lỗi. Vì vậy URI `http://127.0.0.1:8081` trong plan không dùng được.
   → Key directory được phục vụ qua **HTTPS** với chứng chỉ tự ký do lab tự sinh (`keys/tls-cert.pem`, gói `selfsigned`). Origin chỉ tin đúng chứng chỉ này (undici `connect.ca`). `TRUSTED_DIRECTORIES` mặc định = `https://127.0.0.1:8081,https://localhost:8081`. Directory attacker = `https://127.0.0.1:8082`.
   → Hệ quả tốt: giới hạn "directory chạy HTTP" trong plan (4.2) không còn. Directory chạy HTTPS, nhưng dùng chứng chỉ tự ký thay cho PKI công khai.
2. **`jwkToKeyID` export từ `web-bot-auth` là hàm thumbprint thô** `jwkThumbprint(jwk, hash, decode)`: phải truyền thêm hàm hash SHA-256 và hàm mã hóa base64url. Lab bọc lại thành `keyIdOf(jwk)` trong `src/auth/wba.mjs`. Kết quả trùng với `keyid` mà `signerFromJWK`/`verifierFromJWK` tính.
3. **Thư viện tự bắt buộc ký `signature-agent`** khi header có mặt. `profileCandidate` → `verifiedSignatureAgent` ném `PolicyViolation: signature must cover its own signature-agent member` nếu chữ ký không phủ member đó. `sign()` tự thêm component `"signature-agent";key="sig1"`. Lab giữ nguyên hành vi này, như plan yêu cầu.
4. **Thứ tự kiểm tra trong `verify()`** (đọc từ `http-message-sig@0.4.0`): parse header → kiểm tra policy (`requiredComponents`, tham số bắt buộc, `created`/`expires`/`maxAge`/`clockSkew`) → `resolver` → kiểm tra thuật toán → verify mật mã → `validate`. Do đó chữ ký hết hạn (S6) bị loại **trước** khi tra khóa. Nonce chỉ được ghi trong `validate`, tức **sau** khi chữ ký đã hợp lệ: attacker không thể "đốt" nonce bằng chữ ký giả.
5. Thông báo lỗi resolver: khi `resolver` trả `undefined`, thư viện ném `ResolverFailed` với cause `unknown key <keyid>`. Cột `reason` ghi gọn thành `ResolverFailed: unknown key`.
6. Mặc định `sign()` chỉ phủ `@authority` và `signature-agent`, **không** phủ `@method`/`@path`. Lab giữ mặc định của thư viện, đúng profile Web Bot Auth. Ghi chú này dùng cho phần phân tích: chống tái sử dụng chữ ký dựa vào nonce và thời hạn, không dựa vào việc ràng buộc path.

## Thiết kế kịch bản
- **S9** (sửa header đã ký): sau khi bot ký với `Signature-Agent: sig1="https://127.0.0.1:8081"`, attacker đổi giá trị thành `sig1="https://localhost:8081"`. Đây là một URI khác **cũng nằm trong danh sách tin cậy** và trỏ tới cùng directory. Nhờ vậy resolver vẫn tìm ra khóa, và chỉ bước verify mật mã mới phát hiện được thay đổi. Nếu đổi sang directory attacker thì S9 sẽ trùng với lỗi "directory không tin cậy" của S5. Directory trusted vì thế listen trên `localhost` (cả `127.0.0.1` và `::1`), chứng chỉ có SAN cho cả hai.
- **S3**: lật đúng 1 ký tự base64 ở giữa giá trị `Signature` (`A`↔`B`), vẫn là base64 hợp lệ. Mỗi lần thử dùng nonce mới, nên lý do reject chỉ có thể là chữ ký.
- Mọi kịch bản ký (S3–S6, S8, S9) dùng nonce mới cho từng lần thử. Chỉ S7 dùng lại nonce.
- **UA allowlist**: 50 regex. Regex của bot test đặt **cuối danh sách**, nên request hợp lệ phải duyệt hết 50 regex (trường hợp xấu nhất về chi phí).
- **IP allowlist**: CIDR ngẫu nhiên có seed cố định (42), độ dài prefix /16–/28, loại trừ 0/8, 10/8, 127/8. Luôn có `127.0.0.1/32`.
- Directory trả `Content-Type: application/http-message-signatures-directory+json` đúng nguyên văn. JSON được gửi dạng Buffer để Fastify không tự thêm `; charset=utf-8`.
