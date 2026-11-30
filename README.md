# Đế Chế 1 — Rise of Rome Mobile (WebGL2 iOS IPA)

Dự án viết lại từ đầu bằng **WebGL2 GPU Isometric Engine** + **Swift `WKURLSchemeHandler`** cho iPhone/iPad, sử dụng trực tiếp tài nguyên (đồ họa `.slp`, địa hình `Terrain.drs`, icon `Interfac.drs`, âm thanh `sounds.drs`, dữ liệu 16 quân `data2/empires.dat`, chiến thuật AI `data2/*.ai` & bản đồ `.scn`/`.scx`) trích xuất từ bộ cài **Age of Empires 1 + Rise of Rome PC**.

## Tính năng chính
- **Đồ họa & âm thanh gốc AoE1 PC (tổng gói chỉ ~5.9 MB)**:
  - 306 sprite animation (đủ 5 nền kiến trúc Ai Cập / Hy Lạp / Babylon / Châu Á / La Mã qua 4 thời kỳ, lính 8 hướng đi/đánh/chết, lửa cháy nhà, nổ đá pháo) đóng gói thành 4 **WebP Lossless GPU Atlas**.
  - **Shader WebGL2 tô màu động 8 đội** trực tiếp từ bảng màu `50500.bina` trên GPU (không cần nhân 8 bộ ảnh).
  - 43 âm thanh `.wav` gốc từ `sounds.drs` (*Roggan?, Homus!, Wololo!, tiếng chặt gỗ, đào vàng, bắn cung, pháo nổ, kèn báo động*).
- **16 Nền Văn Minh & Cây Công Nghệ chuẩn `empires.dat`**:
  - Đủ 16 quân (Shang, Assyrian, Egyptian, Persian, Greek, Babylonian, Minoan, Hittite, Phoenician, Sumerian, Yamato, Choson, Roman, Carthage, Palmyra, Macedonian) kèm chỉ số bonus và nhánh công nghệ bị khóa chuẩn RoR.
  - Chiến đấu chuẩn AoE1: tách Giáp cận chiến / Giáp tên, khắc chế chủng quân, **lợi thế đánh từ dốc cao (+25% / -20%)**, bắn chặn (**Ballistics**), bắn lan pháo/voi, Phù Thủy hú **WOLOLO** & hồi máu, **câu voi / lùa hươu / sư tử cắn dân**.
- **Đa dạng Bản đồ, Chế độ chơi & AI gốc**:
  - **6 Random Map**: *Hill Country (Đồi Núi)*, *Inland*, *Highland* (sông có cầu cạn), *Mediterranean*, *Oasis*, *Continental*.
  - **6 Bản đồ gốc `.scn`/`.scx`**: *Hill Country (8P)*, *Gold Rush (8P)*, *Oasis (8P)*, *Crossroads (8P)*, *Border Patrol (8P)*, *4V4 Kinh Điển*.
  - **Chế độ chơi**: *Random Map*, *Đời 3 Không Thành (D3KT)*, *Deathmatch*; đấu *FFA* hoặc *Chia Phe (2v2 / 4v4)* kèm **Ngoại giao & Bơm tài nguyên (Tribute)**; thắng bằng *Conquest*, *Kỳ Quan (Wonder)*, *Di Tích / Cổ Vật*, hoặc *Điểm (15 phút)*.
  - **AI chạy bằng 128 file build order gốc** (`data2/*.ai`, `.per`, `rules.rps`).
- **Tối ưu cảm ứng mượt 60 FPS trên iPhone**:
  - Kéo bản đồ 1 ngón có quán tính, chụm 2 ngón zoom, chạm đúp chọn toàn bộ lính cùng loại, nút **Khoanh quân**, thanh **Nhảy nhanh BN/BB/BA/BL** & **Vẩy BE 1 chạm**, Minimap isometric kéo mượt, rung Taptic Engine, chống tắt màn hình.

## Cấu trúc dự án
- `tools/extract_aoe.py` — Script Python giải mã & trích xuất tài nguyên từ `D:\Du_An_VS_Code\AOE 1`.
- `DeCheMobile/AppDelegate.swift` & `GameViewController.swift` — Vỏ iOS Swift dùng `WKURLSchemeHandler` (`aoe://app/...`), pre-warmed Haptics.
- `DeCheMobile/WebGame/`:
  - `data/` — JSON trích xuất (`empires.json`, `sprites.json`, `terrains.json`, `icons.json`, `sounds.json`, `ai_profiles.json`, `scenarios.json`).
  - `assets/` — Atlas WebP (`atlases/`, `terrain/`, `icons/`) và âm thanh (`sounds/`).
  - `js/` — Engine ES6 viết mới (`core/`, `engine/`, `render/`, `audio/`, `ui/`, `main.js`).

## Chạy thử ngay trên Windows (test trong 1 giây)
```powershell
python -m http.server 8088 --bind 127.0.0.1 --directory DeCheMobile\WebGame
```
Sau đó mở trình duyệt vào `http://127.0.0.1:8088` (bật DevTools F12 → chế độ thiết bị iPhone ngang để trải nghiệm y hệt điện thoại).

## Trích xuất lại tài nguyên (nếu cần)
```powershell
python tools\extract_aoe.py
```

## Xuất file `.ipa` cài lên iPhone (GitHub Actions)
> **Lưu ý:** Để repo GitHub ở chế độ **Private** khi tự chơi cá nhân.
1. Push dự án lên nhánh `main` của repo GitHub của bạn.
2. Vào tab **Actions** → workflow **Build De Che Mobile IPA** tự chạy (~2–3 phút).
3. Tải `DeCheMobile.ipa` trong mục **Artifacts** (hoặc **Releases**) và cài lên iPhone bằng **TrollStore**, **AltStore**, **Sideloadly**, hoặc **ESign**.
