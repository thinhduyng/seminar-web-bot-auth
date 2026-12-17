# Hướng dẫn quay demo — Web Bot Auth tại origin server

Tài liệu dành cho thành viên quay video (≤ 15 phút). Demo chạy hoàn toàn trên máy của bạn, chỉ dùng `127.0.0.1`. **Không cần** sudo, Redis, Python, Docker hay `taskset`.

## 1. Yêu cầu máy

- **Node.js ≥ 22.19** (kiểm tra bằng `node -v`). Windows, macOS và Linux đều được.
- Các cổng phải còn trống: `8080–8082`, `8180`, `8280`, `8380`, `9090`, `9190`, `9290`, `9390`.
- Không cần Internet, trừ lúc chạy `npm install`.

## 2. Cài đặt (1 lệnh) và chạy

```bash
cd wba-lab
npm install            # cài thư viện
npm run demo:setup     # tạo khóa test của lab (chỉ lần đầu; đã có thì bỏ qua)
```

| Lệnh | Nội dung | Thời gian |
|---|---|---|
| `npm run demo:headers` | Demo 0: một request đã ký trông như thế nào | ~1 s |
| `npm run demo:security` | Demo 1: bảng ACCEPT/REJECT của 3 cơ chế | ~1 s |
| `npm run demo:latency` | Demo 2: đo nhanh độ trễ xác thực | ~45 s |
| `npm run demo:all` | Chạy cả ba demo liên tiếp | ~45 s |

**Chế độ thuyết trình:** thêm `-- --step` để demo dừng sau mỗi bước và chờ bạn nhấn Enter. Ví dụ:

```bash
npm run demo:security -- --step
npm run demo:headers -- --step
npm run demo:latency -- --rate 200     # đổi tốc độ (mặc định 300 req/s)
```

Mỗi script tự khởi động rồi tự tắt server (origin và key directory). Bạn không cần mở thêm terminal nào.

## 3. Output mẫu và gợi ý thuyết minh

Output dưới đây lấy từ một lần chạy thật trên một thư mục sạch (`npm install && npm run demo:all`, tổng cộng 43 giây). Trên terminal thật, ACCEPT có màu **xanh lá** và REJECT có màu **đỏ**.

### Demo 0 — `npm run demo:headers`

```
===========================================================
  Demo 0 - a signed bot request (Web Bot Auth / RFC 9421)
===========================================================
POST https://origin.lab.test/protected
User-Agent:      LabBot/1.0 (+https://bot.lab.test)
Signature-Agent: sig1="https://127.0.0.1:8081"
                 -> where the origin can fetch the bot's public keys
Signature-Input: sig1=(...)
  covered   "@authority" "signature-agent";key="sig1"
  created   1797162392 (11:46:32 UTC)
  keyid     "ioxrtojWa1kVszionYFkTOikjhsL38puNF9b..." (JWK thumbprint)
  alg       "ed25519"
  expires   1797162452 (11:47:32 UTC)
  nonce     "Lz9oOLAPXOJxZkDPq6Px86yLMg4McS1nLS+5..."
  tag       "web-bot-auth"
Signature:       sig1=:kiuFf/lDDabneu0DqhtSSrSh...IVWDA==:
                 (88 base64 chars, Ed25519 over the covered parts)

======================================================
  Key directory (JWKS) published by the bot operator
======================================================
GET https://127.0.0.1:8081
    /.well-known/http-message-signatures-directory
Content-Type: application/http-message-signatures-directory+json
  key kty=OKP crv=Ed25519 alg=EdDSA  MBRHylvXhLNzgwupme...
  key kty=RSA alg=PS512  tvNJBesPCEl5OonsUV...
Only public keys are published; the private key never leaves the bot.
```
Giá trị `created`, `expires`, `keyid`, `nonce` và `Signature` sẽ khác ở mỗi máy và mỗi lần chạy. Đó là hành vi đúng.

> **Thuyết minh:** "Bot ký request bằng private key. `Signature-Input` cho biết những phần nào được ký (domain và header `Signature-Agent`), thời hạn chữ ký và một nonce dùng một lần. Origin tải public key từ directory mà `Signature-Agent` trỏ tới, nhưng chỉ khi directory đó nằm trong danh sách tin cậy."

### Demo 1 — `npm run demo:security`

```
=====================================
  Demo 1 - who stops a spoofed bot?
=====================================
Every request below claims User-Agent: LabBot/1.0 (the real bot's).
* attacker outside the allowlist: simulated with an allowlist that
  excludes 127.0.0.1 (lab runs on one machine).

Request               UA list       IP:outside*   IP:shared     WBA+nonce
------------------------------------------------------------------------------
1 Legit bot, signed   ACCEPT        ACCEPT        ACCEPT        ACCEPT
2 Fake UA, no sig     ACCEPT        REJECT bad IP ACCEPT        REJECT no sig
3 Fake UA + XFF hdr   ACCEPT        REJECT bad IP ACCEPT        REJECT no sig
4 Tampered signature  ACCEPT        REJECT bad IP ACCEPT        REJECT bad sig
5 Expired signature   ACCEPT        REJECT bad IP ACCEPT        REJECT expired
6 Replay of request 1 ACCEPT        REJECT bad IP ACCEPT        REJECT replay
7 Attacker's own key  ACCEPT        REJECT bad IP ACCEPT        REJECT unk.key
------------------------------------------------------------------------------
side effects executed 7             0             7             1
  ...by attackers     6             0             6             0
```
Bảng này **giống hệt nhau ở mọi lần chạy và trên mọi máy**, và khớp với Thí nghiệm A (`results/correctness_summary.csv`): UA 0%, IP 100% khi attacker ở ngoài và 0% khi dùng chung egress, WBA + nonce 100%.

Bốn cột tương ứng bốn origin chạy song song:
- *UA list*: allowlist theo User-Agent.
- *IP:outside\**: IP allowlist khi attacker ở **ngoài** dải IP được phép. Vì demo chạy trên một máy, trường hợp này được **mô phỏng** bằng một allowlist không chứa `127.0.0.1`. Ở dòng 1, bot hợp lệ gửi từ egress của chính nó (đã được allowlist), nên cột này lấy kết quả của dòng 1 ở cột *IP:shared*.
- *IP:shared*: attacker dùng **chung** egress IP với bot (NAT, cloud, proxy).
- *WBA+nonce*: Web Bot Auth có bật chống replay.

> **Thuyết minh:** "Cả 7 request đều tự nhận là LabBot. UA allowlist tin header nên cho qua hết. IP allowlist chặn được attacker ở ngoài, nhưng thua hoàn toàn khi attacker dùng chung IP với bot. Web Bot Auth chỉ cho bot thật qua đúng một lần: chữ ký bị sửa, hết hạn, gửi lại hay ký bằng khóa lạ đều bị chặn, và mỗi request bị chặn đều có lý do rõ ràng."

### Demo 2 — `npm run demo:latency`

```
======================================================
  Demo 2 - verification latency, open-loop 300 req/s
======================================================
Server-side time to decide accept/reject (t_auth), legit traffic.
Each mechanism: 2 s warm-up + 8 s measured.
  measuring none (no check)   n=2400  errors=0
  measuring UA allowlist      n=2400  errors=0
  measuring IP allowlist      n=2400  errors=0
  measuring Web Bot Auth      n=2400  errors=0

Mechanism           p50 ms    p95 ms    p99 ms    p95 overhead
----------------------------------------------------------------
none (no check)     0.0004    0.0005    0.0007    -
UA allowlist        0.014     0.014     0.018     +0.014 ms
IP allowlist        0.0037    0.0042    0.0074    +0.0037 ms
Web Bot Auth        0.561     0.586     0.626     +0.585 ms

Quick numbers for illustration; official numbers: see REPORT.md
```
Các con số **sẽ khác** trên máy của bạn. Điều phải giữ nguyên là **thứ tự**: `none` < IP ≈ UA (vài micro-giây) ≪ Web Bot Auth (dưới 1 ms).

Lưu ý: ở 300 req/s, WBA thường cho khoảng 0,5–0,6 ms, cao hơn số chính thức trong REPORT (p50 0,16 ms, p95 0,49 ms ở 4.900 req/s). Lý do: khi tải nhẹ, CPU ở trạng thái tiết kiệm điện nên xung nhịp thấp. Nếu bị hỏi, hãy nói đây là số minh họa và số chính thức nằm trong REPORT.

> **Thuyết minh:** "Cái giá của Web Bot Auth là một lần verify chữ ký Ed25519 cho mỗi request, khoảng nửa mili-giây. Con số này lớn hơn UA hay IP check khoảng hai bậc độ lớn, nhưng vẫn rất nhỏ so với thời gian xử lý của một request web thông thường."

## 4. Xử lý sự cố

| Triệu chứng | Cách sửa |
|---|---|
| `ERROR: port(s) 8080 already in use` | Có một demo hoặc server khác đang chạy. Đóng nó, hoặc chờ vài giây rồi chạy lại. Trên Linux/macOS, xem tiến trình đang chiếm cổng bằng `lsof -i :8080`. Trên Windows: `netstat -ano \| findstr :8080`. |
| `ERROR: Node 18.x is too old` | Cài Node.js 22.19 trở lên từ https://nodejs.org, mở lại terminal rồi chạy `node -v`. |
| `ERROR: dependency 'fastify' is not installed` | Chưa chạy `npm install` trong thư mục `wba-lab/`. |
| Windows PowerShell báo lỗi khi chạy `npm` (*running scripts is disabled*) | Dùng **Command Prompt** (`cmd`), hoặc chạy `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` một lần. |
| Windows: chữ có ký tự lạ như `[1;32m` thay vì màu | Dùng **Windows Terminal** (mặc định trên Windows 11), hoặc tắt màu bằng `set NO_COLOR=1` (cmd) / `$env:NO_COLOR=1` (PowerShell). |
| Demo 2 báo `errors=` lớn hơn 0 | Máy đang bận. Đóng bớt ứng dụng hoặc giảm tải: `npm run demo:latency -- --rate 150`. |
| Muốn tạo lại khóa | Xóa thư mục `keys/` rồi chạy `npm run demo:setup`. |

## 5. Mẹo quay video

- **Tăng cỡ chữ terminal** (18–22 pt) và thu nhỏ cửa sổ khoảng 90 cột để chữ to mà không bị xuống dòng. Mọi dòng output đều ≤ 80 ký tự.
- Dùng chế độ `--step` để tự quyết định nhịp nói. Demo 1 với `--step` dừng sau từng dòng request.
- Chạy `npm run demo:all` một lần trước khi quay để kiểm tra cổng và khóa.
- **Quay sẵn một bản dự phòng** (screen recording) của cả ba demo. Nếu lúc quay live bị lỗi, bạn có thể dùng bản đó.
- Demo 1 cho kết quả giống hệt nhau mọi lần nên có thể quay lại bao nhiêu lần cũng được. Demo 2 thì mỗi lần ra số hơi khác.
