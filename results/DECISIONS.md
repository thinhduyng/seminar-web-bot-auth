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

## Thí nghiệm A
- Mỗi cơ chế chạy trên một server khởi động lại từ đầu, với `LOG=full`. Ngoài 5 cơ chế của plan, chạy thêm `wba-nonce-redis` [EXT] (Redis trong Docker).
- S7: mỗi ô (cơ chế × vị trí) có 1 request L1 gốc gửi từ `127.0.0.1`. Request gốc được ghi vào CSV với `attempt=0, counted=0` và không tính vào metric. Sau đó gửi lại nguyên văn 100 lần từ vị trí attacker.
- `127.0.0.2` bind được trên máy này (Linux), nên vị trí `outside` chạy được, không N/A.

## Thí nghiệm B — phương pháp đo
- **Ghim CPU theo topology vật lý.** Trên máy này, CPU logic `0` và `1` là hai luồng SMT của **cùng một** lõi vật lý (`thread_siblings_list = 0-1`). Ghim `taskset -c 0,1` như cách hiểu đơn giản của plan sẽ chỉ cho server 1 lõi vật lý. Vì vậy `cpuPlan()` chọn mỗi lõi vật lý một CPU logic: server `0,2`, client `4,6`, directory `8`, Redis (Docker `--cpuset-cpus`) `10`. Các luồng SMT anh em (1,3,5,7,9,11) được để trống. Server có 2 lõi vật lý là cần thiết vì WebCrypto `verify` của Node chạy trên threadpool của libuv.
- CPU governor là `powersave` (driver `amd-pstate-epp`, EPP `balance_performance`). Đổi governor cần sudo nên giữ nguyên. Đây là một nguồn nhiễu, đã ghi trong `env.json`.
- **Percentile được tính chính xác** bằng cách sort toàn bộ mẫu (nearest-rank), cả phía server lẫn client, **thay vì dùng `hdr-histogram-js`**. Vì toàn bộ mẫu đều được giữ lại (`Float64Array` cấp phát trước), percentile chính xác tốt hơn histogram xấp xỉ. Gói `hdr-histogram-js` đã được gỡ.
- Ký sẵn bằng signer đồng bộ (`node:crypto` Ed25519/RSA-PSS) qua `signSync()` của thư viện. Keyid lấy từ `signerFromJWK` nên giống hệt keyid của bản async.
- Giữa warm-up và đo: dừng lịch gửi warm-up, chờ hết request đang bay (drain), rồi mới `POST /__reset`. Nhờ vậy không có request warm-up nào lẫn vào mẫu đo.
- Lỗi = lỗi transport/timeout (10 s) cộng với status khác kỳ vọng (200 cho L1, 403 cho W6).
- Calibration dùng các lần chạy ngắn (warm-up 3 s + đo 10 s) cho mỗi mức R. Sau lần FAIL đầu tiên, chia đôi khoảng tối đa 3 lần (bội số của 100). `R_sat` = mức R thấp nhất bị FAIL. Tiêu chí FAIL: client p99 > 50 ms, **hoặc** lỗi > 1%, **hoặc** throughput đạt < 95% R. Tiêu chí cuối được thêm vào vì với open-loop, generator không theo kịp lịch cũng là bão hòa.
- **`t_auth` của WBA dưới tải gồm cả thời gian chờ event loop.** `verify()` là async (WebCrypto), nên trong lúc một request chờ kết quả verify, event loop có thể xử lý request khác. `t_auth` đo wall-clock từ đầu hook tới lúc ra quyết định, tức là độ trễ xác thực mà request thực sự chịu. Micro-benchmark (tuần tự, không HTTP) cho biết chi phí thuần của `verify()`.

## Calibration và chọn R (xem `results/calibration.csv`, `calibration.json`)
- `R_sat(B0)` = **28.000 req/s** (FAIL ở 28.000 với client p99 152 ms, OK ở 27.000). Theo đúng quy tắc của plan, R chuẩn = 50% × 28.000 = **14.000 req/s**.
- Calibration thêm cho W1 cho thấy `R_sat(W1)` = **9.800 req/s** (FAIL ở 9.800 với client p99 194 ms, OK ở 9.500). Nếu chạy W1 ở 14.000 req/s thì server bị quá tải: hàng đợi tăng không giới hạn và `t_auth` sẽ đo thời gian xếp hàng thay vì thời gian xác thực. Khi đó so sánh không còn ý nghĩa.
- **Quyết định (an toàn hơn):** R chuẩn = 50% × min(R_sat(B0), R_sat(W1)) = **4.900 req/s**, dùng cho mọi cấu hình B0–W6. Như vậy mọi cơ chế đều được đo ở cùng một tải vừa phải mà cơ chế nặng nhất vẫn chịu được.
- Ladder (LAD) dùng 25/50/75/90% của `R_sat_ref` = 9.800, tức 2.400 / 4.900 / 7.300 / 8.800 req/s, cho B1 và W1. Mức 90% gần ngưỡng bão hòa của W1, đây là chủ ý để thấy đuôi latency tăng.
- Dispatcher fetch directory của origin: tăng từ 16 lên 128 kết nối trước khi chạy ma trận. Với `KEY_CACHE=cold` và `DIR_DELAY_MS=20`, 16 kết nối chỉ cho tối đa ~800 fetch/s. Khi đó giới hạn đến từ cấu hình của chính lab chứ không phải từ thiết kế.

## Kết quả kiểm tra M7 (tái lập)
- Chạy lại B1 và W1 một lần sau toàn bộ ma trận. Kết quả: B1 p95 0,0038 ms so với median 0,0057 ms (−34,1%), W1 p95 0,413 ms so với median 0,494 ms (−16,5%). **Cả hai đều UNSTABLE** theo ngưỡng 15% của plan, và REPORT ghi lại cả hai giá trị. Không bỏ hay chạy lại để "làm đẹp" số.
- Chẩn đoán (từ `latency_raw/`): p50 của W1 rất ổn định (0,159–0,165 ms), còn p95 nằm trên phần đuôi do các request xen kẽ trên event loop. Tỷ lệ request có `t_auth > 0,25 ms` dao động từ 6,8% đến 14,1% giữa các lần chạy. Ladder ở 8.800 req/s cho p50 *thấp hơn* ở 7.300 req/s, gợi ý rằng governor `powersave` nâng xung nhịp khi tải cao. Đây là giả thuyết, chưa kiểm chứng (cần root).

## Demo (mục 10)
- Demo 1 chạy 4 origin song song trên các cặp cổng 8080/9090, 8180/9190, 8280/9290 và 8380/9390, và gửi cùng một request tới cả 4 cùng lúc. Cột "IP:outside*" dùng `IP_INCLUDE_LOOPBACK=false` (allowlist không chứa 127.0.0.1) để mô phỏng attacker ở ngoài. Ở dòng request hợp lệ, cột này hiển thị kết quả của origin có allowlist chứa egress của bot, và không gửi request lần hai.
- Thêm cột "IP:shared" (không có trong plan 10.3) để demo thể hiện đúng điểm yếu chính của IP allowlist, khớp với Thí nghiệm A.
- `demo/run.mjs` kiểm tra phiên bản Node và các dependency **trước** khi import bất cứ module nào. Nhờ vậy khi chưa `npm install`, người dùng thấy lỗi 1 dòng kèm gợi ý thay vì stack trace.
- M8: `git archive` ra thư mục sạch, rồi `npm install && npm run demo:all`: chạy xong trong 43 s, exit 0. Bảng Demo 1 giống hệt giữa hai lần chạy và khớp `correctness_summary.csv`.

## run-all.sh
- `node --test` mặc định chạy các file test **song song**, nên M1 và M2 tranh nhau cổng của directory. Đã thêm `--test-concurrency=1`. `run-all.sh` đã được chạy thử end-to-end trên một bản sao (giữ kết quả benchmark cũ nên bỏ qua các lần đo đã có): exit 0, Thí nghiệm A tái lập giống hệt, 43/43 kiểm tra PASS.
- Redis container `wba-redis` được tạo thủ công trong lần chạy này và đã được dừng và xóa khi xong. `run-all.sh` tự tạo và tự xóa container nếu chính nó khởi động container đó.
