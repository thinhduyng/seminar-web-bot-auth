# Web Bot Auth tại origin server: hiệu quả bảo mật và độ trễ xác thực

> Mọi con số trong báo cáo này được lấy từ các file trong `results/`, do `analysis/analyze.py` sinh ra từ dữ liệu thô (`correctness_raw.csv`, `latency_summary.csv`, `latency_raw/`, `microbench.csv`). Các quyết định và sai khác so với kế hoạch ban đầu được ghi trong `results/DECISIONS.md`.

## 1. Câu hỏi, metric và định nghĩa

**Câu hỏi:** *What is the security efficacy and latency overhead of implementing Web Bot Auth (RFC 9421) at an origin server?*

Hai metric, đo cho ba cơ chế (**User-Agent allowlist**, **IP allowlist**, **Web Bot Auth**) cùng một baseline `none` (không kiểm tra gì):

1. **% spoofed requests rejected.** Một request giả mạo được tính là *bị từ chối* **khi và chỉ khi side effect được bảo vệ không xảy ra**. Side effect ở đây là bộ đếm `sideEffectCount` của `POST /protected`, đọc trước và sau mỗi request qua cổng admin. Status code chỉ dùng để đối chiếu: không có request nào nhận 403 mà side effect vẫn chạy, và trong toàn bộ 11.400 request được tính (11.412 dòng trừ 12 request S7 gốc), status code luôn khớp với side effect (`results/checks.md`).
2. **p95 verification latency (ms).** `t_auth` được đo phía server bằng `process.hrtime.bigint()`, từ đầu hook `onRequest` đến lúc có quyết định accept/reject. Khoảng thời gian này gồm parse header, tra khóa, verify chữ ký, kiểm tra thời hạn và nonce. Nó không gồm ghi log và serialize response.

## 2. Môi trường và phương pháp

- **Máy:** AMD Ryzen 7 PRO 7840HS (8 lõi vật lý / 16 luồng), RAM 14,9 GB, Debian 13 (kernel 6.12), CPU governor `powersave` (amd-pstate-epp, EPP `balance_performance`). **Phần mềm:** Node v26.15.0, `web-bot-auth` 0.3.0 (hiện thực theo `draft-ietf-webbotauth-httpsig-protocol-01`), `http-message-sig` 0.4.0, Fastify 5.12.9, undici 8.14.1, Redis 7.4.12 (Docker). Chi tiết xem `results/env.json`.
- **Topology (một máy, loopback):** origin `127.0.0.1:8080` (cổng admin `:9090`). Hai key directory chạy **HTTPS** với chứng chỉ tự ký của lab: trusted `:8081` và attacker `:8082`. Lý do dùng HTTPS: thư viện 0.3.0 từ chối `Signature-Agent` không phải `https:`. Bot hợp lệ gửi từ `127.0.0.1`. Attacker bên ngoài gửi từ `127.0.0.2`, là địa chỉ nguồn TCP thật nhờ undici `localAddress`. Attacker dùng chung egress (mô phỏng NAT, cloud hoặc proxy dùng chung) gửi từ `127.0.0.1`.
- **Cấu hình WBA:** `verify()` với `requiredComponents: ["@authority"]`, `maxAge` 300 s, `clockSkew` 5 s. Authority lấy từ cấu hình (`origin.lab.test`), **không** lấy từ header `Host`. Resolver chỉ tin các directory nằm trong `TRUSTED_DIRECTORIES` và cache verifier 1 giờ. Nonce được ghi theo kiểu atomic set-if-absent trong `validate()`, tức **chỉ sau khi chữ ký đã hợp lệ**. Nhờ vậy attacker không thể chiếm trước nonce bằng chữ ký giả.
- **Thí nghiệm A (bảo mật):** 9 kịch bản giả mạo S1–S9, mỗi kịch bản 100 lần × 2 vị trí attacker × mỗi cơ chế, gửi tuần tự. Mỗi cơ chế chạy trên một server khởi động mới. Thêm 100 request hợp lệ L1 cho mỗi cơ chế để đo tỷ lệ chấp nhận request hợp lệ.
- **Thí nghiệm B (độ trễ):** load generator **open-loop** tốc độ cố định. Latency phía client tính từ *thời điểm dự định gửi* để tránh coordinated omission. Dùng `undici.Pool` 64 kết nối. Mọi request được **ký sẵn**, mỗi request một nonce riêng. Mỗi cấu hình chạy **3 lần**, mỗi lần warm-up 10 s rồi đo 30 s. Báo cáo median của 3 lần kèm khoảng min–max. **Ghim CPU theo lõi vật lý:** server CPU 0,2; client 4,6; directory 8; Redis 10. Các luồng SMT anh em để trống.
- **Chọn tải R.** Calibration cho thấy R_sat(B0) = 28.000 req/s, nhưng R_sat(W1) chỉ là 9.800 req/s. Theo đúng plan, R = 50% × R_sat(B0) = 14.000 req/s, mức này vượt quá khả năng của WBA nên sẽ đo thời gian xếp hàng chứ không đo thời gian xác thực. Vì vậy dùng **R = 4.900 req/s** (50% của mức bão hòa thấp hơn) cho mọi cấu hình. Đây là sai khác có chủ ý so với plan (`DECISIONS.md`).

## 3. Kết quả chính

![Hiệu quả bảo mật](results/fig1_rejection.png)

| Mechanism | % spoofed rejected (attacker outside egress) | % spoofed rejected (attacker on shared egress) | Legit accepted % | p50 (ms) | **p95 verification latency (ms)** | p99 (ms) | p95 overhead vs none (ms) |
|---|---|---|---|---|---|---|---|
| User-Agent allowlist | 0.0% (0/900) | 0.0% (0/900) | 100% (100/100) | 0.0024 | **0.0057** | 0.014 | +0.0056 |
| IP allowlist | 100.0% (900/900) | 0.0% (0/900) | 100% (100/100) | 0.0004 | **0.00088** | 0.0023 | +0.00073 |
| Web Bot Auth (nonce off) | 88.9% (800/900) | 88.9% (800/900) | 100% (100/100) | 0.153 | **0.401** | 1.721 | +0.401 |
| Web Bot Auth (nonce memory) | 100.0% (900/900) | 100.0% (900/900) | 100% (100/100) | 0.162 | **0.494** | 1.694 | +0.494 |

Baseline `none` (B0): p50 6.1e-05 ms, p95 0.00015 ms, p99 0.00028 ms. Tải open-loop 4.900 req/s, 30 s × 3 lần cho mỗi cấu hình, đo phía server; latency là median của 3 lần. Mỗi ô rejection gồm 9 kịch bản × 100 lần thử. (Nguồn: `results/main_table.md`, `main_table.csv`.)

**Trả lời câu hỏi.** Trên 9 kịch bản giả mạo (900 lần thử cho mỗi vị trí attacker):
- **UA allowlist** từ chối **0%**.
- **IP allowlist** từ chối **100%** khi attacker ở ngoài, nhưng **0%** khi attacker dùng chung egress IP với bot.
- **Web Bot Auth có nonce store** từ chối **100%** ở **cả hai** vị trí, và vẫn chấp nhận 100% request hợp lệ. Khi tắt nonce, tỷ lệ là 88,9%, vì toàn bộ request replay (S7) lọt qua.

Cái giá là p95 verification latency **0,494 ms**, tức +0,494 ms so với không kiểm tra. Hai baseline rẻ hơn nhiều: 0,0057 ms (UA) và 0,00088 ms (IP). Tóm lại: chi phí thêm dưới 0,5 ms ở p95 trên mỗi request, và đổi lại là khả năng chặn giả mạo không phụ thuộc vào vị trí mạng của attacker.

![Phân vị độ trễ](results/fig2_latency_pct.png)
![CDF](results/fig3_cdf.png)

## 4. Phân tích

**Vì sao UA allowlist không chặn được gì (0/1.800).** Mọi request giả mạo đều gửi đúng chuỗi `LabBot/1.0 (+https://bot.lab.test)`. User-Agent là một header do client tự khai, nên khớp regex không chứng minh được danh tính. Ở cả 9 kịch bản và cả 2 vị trí, side effect đều chạy (`rejection_by_scenario.md`).

**IP allowlist phụ thuộc hoàn toàn vào vị trí attacker.** Khi attacker gửi từ `127.0.0.2` (ngoài danh sách), 900/900 request bị chặn, kể cả S2 có kèm `X-Forwarded-For: 127.0.0.1`, vì server lấy IP từ socket TCP. Khi attacker gửi từ cùng egress với bot (`127.0.0.1`, mô phỏng NAT, cloud hoặc proxy dùng chung), 0/900 bị chặn. IP chỉ xác thực *mạng*, không xác thực *bot*. **Cấu hình sai `X-Forwarded-For`** (server tin header do client gửi) làm S2 lọt qua 100/100 ngay cả khi attacker ở ngoài. Tỷ lệ từ chối khi đó giảm từ 100% xuống 88,9% (800/900).

**Web Bot Auth chặn từng loại tấn công ở đúng bước tương ứng** (lý do reject do origin ghi lại):

| Kịch bản | Bị chặn ở bước | Lý do |
|---|---|---|
| S1, S2: không có chữ ký | parse | `MissingField: Missing field signature` |
| S3: lật 1 byte chữ ký | verify mật mã | `VerificationFailed` |
| S4: khóa attacker, trỏ tới trusted directory | resolver | `ResolverFailed: unknown key` (keyid không có trong JWKS) |
| S5: directory do attacker chỉ định | resolver | `ResolverFailed: unknown key` (directory không nằm trong danh sách tin cậy, server **không fetch**) |
| S6: hết hạn | kiểm tra policy, *trước* khi tra khóa | `PolicyViolation: Signature has expired` |
| S7: replay | `validate()` (nonce) | `PolicyViolation: signature rejected by profile validation`; **chỉ khi nonce store bật** |
| S8: chữ ký cho `other.lab.test` kèm `Host` giả | verify mật mã | `VerificationFailed`, vì `@authority` được dựng từ cấu hình chứ không từ `Host` |
| S9: đổi `Signature-Agent` sang một directory khác cũng được tin cậy | verify mật mã | `VerificationFailed`: header này nằm trong phần được ký |

Kết quả không phụ thuộc vào vị trí mạng: WBA cho cùng tỷ lệ 900/900 (nonce memory, và cả nonce Redis) ở cả `outside` lẫn `shared-egress`.

**Replay và nonce store.** Khi không có nonce store, 100/100 request replay của S7 được chấp nhận ở cả hai vị trí. Đây là toàn bộ chênh lệch giữa 88,9% và 100%. Một chữ ký còn hạn (TTL 60 s trong thí nghiệm, `maxAge` 300 s) có thể được dùng lại tùy ý. Lý do là chữ ký mặc định của profile Web Bot Auth chỉ phủ `@authority` và `signature-agent`, không phủ `@method` hay `@path`. Nonce store (in-memory, hoặc Redis `SET NX EXAT`) chặn 100% replay. Đổi lại, origin phải giữ state cho đến khi chữ ký hết hạn, và nếu có nhiều instance thì phải dùng store dùng chung như Redis.

**Overhead nằm ở đâu.**

- *Chi phí mật mã thuần.* Micro-benchmark gọi `verify()` trong cùng process, tuần tự, không qua HTTP (`results/microbench.md`): ed25519 p50 **0,159 ms**, p95 **0,180 ms** (nonce memory), và p95 0,174 ms khi tắt nonce. p50 của W1 qua HTTP là 0,162 ms, gần như bằng micro-benchmark. Như vậy **ở trung vị, gần như toàn bộ overhead là bản thân `verify()`** (parse structured header, dựng signature base, verify Ed25519 bằng WebCrypto).
- *Đuôi phân phối dưới tải.* p95 của W1 (0,494 ms) cao gấp khoảng 2,7 lần p95 của micro-benchmark. Nguyên nhân: `verify()` là async, nên trong lúc một request chờ WebCrypto, event loop phục vụ request khác. `t_auth` đo wall-clock, nên gồm cả thời gian chờ này. Đường CDF của W1 dựng đứng quanh 0,16 ms rồi có đuôi dài (fig3). Biên độ p95 giữa 3 lần chạy khá rộng, 0,322–0,550 ms. Phần cứng không đổi; khác biệt đến từ cách các request xen kẽ nhau.
- *Nonce store:* W2 (off) p95 0,401 ms so với W1 (memory) 0,494 ms; p50 lần lượt 0,153 và 0,162 ms. Khoảng min–max của hai cấu hình chồng lên nhau ([0,262–0,433] và [0,322–0,550]). Ở p50, tra `Map` chỉ thêm khoảng 0,01 ms. **Redis** (W3) đẩy p50 lên 0,275 ms (+0,11 ms so với memory, do thêm một round-trip qua loopback), còn p95 là 0,530 ms.
- *Cache khóa:* đây là yếu tố lớn nhất. Khi fetch directory ở **mỗi** request qua HTTPS keep-alive mà không có độ trễ mạng (W4 +0 ms), p95 tăng lên **1,910 ms**, gần gấp 4 lần W1. Khi thêm 20 ms độ trễ mạng giả lập (W4 +20 ms), p50 là 21,4 ms và p95 23,7 ms, và hệ thống **không theo kịp tải**: chỉ đạt khoảng 2.895/4.900 req/s, client p99 khoảng 20,5 s. **Cache khóa (warm) là điều kiện bắt buộc** để overhead ở mức dưới 1 ms.
- *Thuật toán:* RSA-PSS-SHA512 2048-bit (W5) cho p50 0,109 ms và p95 0,376 ms, *thấp hơn* ed25519. Lý do: verify RSA với e = 65537 rẻ, phần đắt nằm ở phía ký. Micro-benchmark cho cùng xu hướng (p50 0,106 so với 0,159 ms).
- *Đường từ chối (W6):* request có chữ ký hỏng (S3) tốn chi phí ngang một request hợp lệ (p95 0,517 ms), vì phải chạy verify mật mã thì mới biết là hỏng. Khóa lạ (S4, p95 0,077 ms) và chữ ký hết hạn (S6, p95 0,070 ms) bị loại trước bước mật mã nên rẻ hơn khoảng 7 lần. Hệ quả vận hành: attacker biết một keyid hợp lệ có thể buộc server tốn một lần verify Ed25519 cho mỗi request rác. Cần rate limit ở tầng trước.
- *Kích thước IP allowlist:* với 10, 100, 1.000 và 10.000 CIDR, p95 đều khoảng 0,001 ms. `net.BlockList` không làm chi phí tăng đáng kể trong khoảng này.
- *Năng lực xử lý:* trên một tiến trình Node, mức bão hòa giảm từ 28.000 req/s (B0) xuống 9.800 req/s (W1), tức khoảng 2,9 lần. Đây là một dạng chi phí khác bên cạnh độ trễ, cần tính khi định cỡ hạ tầng.

**Độ trễ theo mức tải (ladder, `results/ladder_table.csv`, fig5).** B1 và W1 được đo ở 25%, 50%, 75% và 90% của R_sat(W1) = 9.800 req/s, tức 2.400 / 4.900 / 7.300 / 8.800 req/s, mỗi mức 3 lần:

| R (req/s) | W1 p50 (ms, median) | W1 p95 (ms, median [min–max]) | W1 p99 (ms) | B1 p95 (ms) |
|---|---|---|---|---|
| 2.400 | 0,163 | 0,204 [0,196–0,206] | 0,416 | 0,0058 |
| 4.900 | 0,160 | 0,312 [0,290–0,323] | 1,026 | 0,0041 |
| 7.300 | 0,209 | 1,055 [1,042–1,212] | 2,666 | 0,0038 |
| 8.800 | 0,185 | 0,306 [0,300–1,519] | 2,221 | 0,0038 |

Ở tải thấp (2.400 req/s), p95 của W1 (0,204 ms) gần bằng micro-benchmark (0,180 ms). Như vậy phần đuôi ở 4.900 req/s là do các request xen kẽ nhau trên event loop, không phải do chi phí mật mã tăng. p95 tăng lên khoảng 1 ms ở 7.300 req/s. Mức 8.800 req/s **không đơn điệu**: 2 lần chạy cho p95 khoảng 0,30 ms, lần còn lại 1,52 ms, và p50 ở 8.800 (0,185 ms) lại *thấp hơn* ở 7.300 (0,209 ms). Xếp hàng không thể làm trung vị nhanh hơn khi tải tăng. Giả thuyết hợp lý nhất là CPU governor `powersave` (amd-pstate-epp) nâng xung nhịp khi lõi bận hơn. Giả thuyết này **chưa được kiểm chứng**, vì đổi governor cần quyền root. B1 không đổi đáng kể theo tải (p95 0,004–0,006 ms).

![Các yếu tố ảnh hưởng](results/fig4_factors.png)
![Ladder](results/fig5_ladder.png)

**Kiểm tra hợp lý (plan mục 8):** B0 có p95 nhỏ nhất; p95 của W1 lớn hơn p95 của B1; WBA có nonce memory từ chối 100% S7; WBA tắt nonce chấp nhận S7; S8 bị WBA từ chối. Tất cả PASS (`results/checks.md`, 43/43 kiểm tra PASS).

**Kiểm tra tái lập (M7, `results/repro_check.csv`).** Chạy thêm một lần B1 và W1 ở R = 4.900 req/s, sau toàn bộ ma trận:

| Cấu hình | p95 median 3 lần (ms) | p95 lần chạy lại (ms) | Lệch | Trạng thái |
|---|---|---|---|---|
| B1 | 0,0057 | 0,0038 | −34,1% | **UNSTABLE** |
| W1 | 0,4942 | 0,4127 | −16,5% | **UNSTABLE** |

Cả hai đều vượt ngưỡng ±15% nên được ghi là **UNSTABLE**, đúng theo quy tắc của plan. Cần đọc con số này đúng cách:
- Với B1, độ lệch tuyệt đối chỉ khoảng **2 µs**, và 3 lần chạy chính vốn đã dao động 0,0040–0,0059 ms. Ở thang micro-giây, nhiễu của hệ điều hành và xung nhịp chiếm tỷ trọng lớn.
- Với W1, lần chạy lại (0,413 ms) nằm **trong** khoảng của 3 lần chạy chính (0,322–0,550 ms). p50 thì rất ổn định: 0,159–0,165 ms ở mọi lần chạy tại 4.900 req/s.
- Nguyên nhân là p95 của W1 nằm ngay trên phần đuôi. Tỷ lệ request phải chờ sau một lần verify khác (t_auth > 0,25 ms) dao động từ 6,8% đến 14,1% giữa các lần chạy. Chỉ cần tỷ lệ này vượt hay không vượt 5% một chút là p95 dịch chuyển mạnh.

Kết luận: **p95 của WBA nằm trong khoảng 0,3–0,55 ms ở tải vừa phải trên máy này.** Con số 0,494 ms trong bảng chính là median của 3 lần chạy chứ không phải một hằng số chính xác. Kết luận so sánh không thay đổi: WBA chậm hơn UA/IP allowlist khoảng 2 bậc độ lớn, nhưng vẫn dưới 1 ms.

## 5. Hạn chế

- **Một máy, loopback.** Không có độ trễ mạng thật, không có mất gói. Client và server dùng chung một CPU package, dù đã được ghim vào các lõi vật lý khác nhau. CPU governor để ở `powersave` vì không có quyền đổi. Con số tuyệt đối sẽ khác trên máy khác; tỷ lệ tương đối giữa các cơ chế có ý nghĩa hơn.
- **Directory chạy HTTPS với chứng chỉ tự ký** do lab sinh ra. Đây không phải PKI công khai, và origin tin đúng một chứng chỉ đó.
- **Chỉ thử một implementation** (`web-bot-auth` 0.3.0, trên Node). Chuẩn vẫn đang là bản draft (`draft-ietf-webbotauth-httpsig-protocol-01`). Các bản sau hoặc implementation khác (Rust, Go, CDN edge) có thể có chi phí khác.
- **Các kịch bản tấn công là tập hữu hạn** (S1–S9) và cố định cho mỗi lần thử. Kết quả không khái quát cho toàn Internet hay cho mọi kiểu attacker.
- **Lộ private key nằm ngoài phạm vi.** Nếu attacker có private key của bot thì WBA không giúp được; khi đó cần thu hồi hoặc xoay khóa qua directory.
- Vì R = 4.900 req/s (thay vì 14.000 như plan), con số độ trễ phản ánh tải vừa phải. Gần mức bão hòa, đuôi phân phối tăng mạnh (xem mục ladder).

## 6. Cách chạy lại

```bash
cd wba-lab
npm install
./src/run-all.sh          # toàn bộ: test M1–M3, Thí nghiệm A, micro-benchmark, calibration, CORE + EXT + ladder + M7, phân tích
./src/run-all.sh --core-only   # chỉ phần CORE (~20 phút)
```
Yêu cầu: Linux, Node ≥ 22.19. Python 3 (script tự tạo venv). Docker là tùy chọn, chỉ cần cho các cấu hình Redis; không có Docker thì các cấu hình này được đánh dấu N/A. Các lần đo đã chạy xong sẽ được bỏ qua; thêm `--fresh` để đo lại từ đầu. Demo cho video: xem `demo/DEMO.md`.
